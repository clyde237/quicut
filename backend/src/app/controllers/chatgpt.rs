//! Sign in with ChatGPT for a local installation. Tokens live only in the Rust process.
use crate::{
    app::state::AppState,
    error::{AppError, AppResult},
};
use axum::{
    extract::{Query, State},
    response::IntoResponse,
    Json,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use chrono::Utc;
use reqwest::Url;
use ring::{digest, signature};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};
use tokio::sync::Mutex;
use uuid::Uuid;

const RESOURCE: &str = "https://api.openai.com/v1";
const TOKEN: &str = "https://auth.openai.com/api/accounts/oauth/token";
const DYNAMIC: &str = "dynamic_agent_client";
const SCOPE: &str = "chatgpt.tokens.use.direct";
fn failed() -> AppError {
    AppError::Upstream("Connexion ChatGPT impossible. Vérifiez le réseau et l’autorisation d’utiliser votre forfait.".into())
}
fn hash(s: &str) -> String {
    B64.encode(digest::digest(&digest::SHA256, s.as_bytes()))
}
fn random() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}
struct Attempt {
    state: String,
    nonce: String,
    verifier: String,
    redirect: String,
    expires: i64,
    registration: Option<(String, String)>,
}
struct Session {
    client: String,
    label: String,
    token: Tokens,
    expires: i64,
    model: String,
}
#[derive(Default)]
pub struct Account {
    pending: Option<Attempt>,
    session: Option<Session>,
}
pub type Shared = Arc<Mutex<Account>>;
#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: Option<String>,
    id_token: Option<String>,
    expires_in: i64,
    scope: Option<String>,
}
fn verify_scope(token: &Tokens) -> AppResult<()> {
    if token.access_token.is_empty()
        || !(1..=31_536_000).contains(&token.expires_in)
        || !token
            .scope
            .as_deref()
            .unwrap_or_default()
            .split_whitespace()
            .any(|s| s == SCOPE)
    {
        return Err(failed());
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct Login {
    #[serde(default)]
    new_account: bool,
}

pub async fn login(State(app): State<AppState>, Json(body): Json<Login>) -> AppResult<Json<Value>> {
    let mut account = app.chatgpt.lock().await;
    if account.session.is_some() {
        return Err(AppError::BadRequest(
            "Déconnectez d’abord le compte actif.".into(),
        ));
    }
    sqlx::query("INSERT OR IGNORE INTO agent_registration (slot,host) VALUES (1,?)")
        .bind(Uuid::new_v4().urn().to_string())
        .execute(&app.db)
        .await?;
    let (host, client, subject): (String, Option<String>, Option<String>) =
        sqlx::query_as("SELECT host,client,subject_hash FROM agent_registration WHERE slot=1")
            .fetch_one(&app.db)
            .await?;
    let attempt = Attempt {
        state: random(),
        nonce: random(),
        verifier: random(),
        expires: Utc::now().timestamp() + 300,
        redirect: format!("http://127.0.0.1:{}/auth/callback", app.config.port),
        registration: if body.new_account {
            None
        } else {
            client.zip(subject)
        },
    };
    let mut url =
        Url::parse("https://auth.openai.com/api/accounts/authorize").map_err(|_| failed())?;
    let client = attempt
        .registration
        .as_ref()
        .map_or(DYNAMIC, |p| p.0.as_str());
    url.query_pairs_mut().extend_pairs([
        ("client_id", client),
        ("ext_agent_host_id", &host),
        ("response_type", "code"),
        ("redirect_uri", &attempt.redirect),
        ("resource", RESOURCE),
        ("state", &attempt.state),
        (
            "scope",
            "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
        ),
        ("nonce", &attempt.nonce),
        ("code_challenge_method", "S256"),
        ("code_challenge", &hash(&attempt.verifier)),
    ]);
    if client == DYNAMIC {
        url.query_pairs_mut()
            .append_pair("agent_name_hint", "QuiCut");
    }
    account.pending = Some(attempt);
    Ok(Json(json!({"url":url.as_str()})))
}

fn decode(part: &str) -> AppResult<Value> {
    serde_json::from_slice(&B64.decode(part).map_err(|_| failed())?).map_err(|_| failed())
}
fn claims(jwt: &str, keys: &Value, client: &str, nonce: &str) -> AppResult<Value> {
    let (message, sig) = jwt.rsplit_once('.').ok_or_else(failed)?;
    let (header, payload) = message.split_once('.').ok_or_else(failed)?;
    let h = decode(header)?;
    let kid = h["kid"]
        .as_str()
        .filter(|k| !k.is_empty())
        .ok_or_else(failed)?;
    if h["alg"] != "RS256" {
        return Err(failed());
    }
    let mut matches = keys["keys"]
        .as_array()
        .ok_or_else(failed)?
        .iter()
        .filter(|k| k["kid"] == kid);
    let key = matches.next().ok_or_else(failed)?;
    if matches.next().is_some()
        || key["kty"] != "RSA"
        || key.get("alg").is_some_and(|v| v != "RS256")
        || key.get("use").is_some_and(|v| v != "sig")
        || key.get("key_ops").is_some_and(|v| {
            !v.as_array()
                .is_some_and(|ops| ops.iter().any(|op| op == "verify"))
        })
    {
        return Err(failed());
    }
    let parameter = |k: &str| {
        B64.decode(key[k].as_str().unwrap_or_default())
            .map_err(|_| failed())
    };
    signature::RsaPublicKeyComponents {
        n: parameter("n")?,
        e: parameter("e")?,
    }
    .verify(
        &signature::RSA_PKCS1_2048_8192_SHA256,
        message.as_bytes(),
        &B64.decode(sig).map_err(|_| failed())?,
    )
    .map_err(|_| failed())?;
    let identity = decode(payload)?;
    let now = Utc::now().timestamp();
    let audience = &identity["aud"];
    if identity["iss"] != "https://auth.openai.com"
        || identity["nonce"] != nonce
        || !(audience == client
            || audience.as_array().is_some_and(|ids| {
                ids.iter().any(|id| id == client) && (ids.len() == 1 || identity["azp"] == client)
            }))
        || identity.get("azp").is_some_and(|v| v != client)
        || identity["exp"].as_i64().ok_or_else(failed)? <= now
        || identity["iat"].as_i64().ok_or_else(failed)? > now + 5
        || identity["nbf"].as_i64().is_some_and(|t| t > now + 5)
        || identity["sub"].as_str().unwrap_or_default().is_empty()
    {
        return Err(failed());
    }
    Ok(identity)
}

#[derive(Deserialize)]
pub struct Callback {
    state: String,
    code: Option<String>,
    client_id: Option<String>,
    error: Option<String>,
}
async fn exchange(app: &AppState, pending: Attempt, cb: Callback) -> AppResult<Session> {
    if cb.error.is_some() || pending.expires <= Utc::now().timestamp() {
        return Err(failed());
    }
    let client = cb
        .client_id
        .or_else(|| pending.registration.as_ref().map(|r| r.0.clone()))
        .filter(|c| !c.is_empty() && c != DYNAMIC && c.len() < 512)
        .ok_or_else(failed)?;
    if pending.registration.as_ref().is_some_and(|r| r.0 != client) {
        return Err(failed());
    }
    let code = cb.code.ok_or_else(failed)?;
    let token: Tokens = app
        .http_client
        .post(TOKEN)
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", &client),
            ("code", &code),
            ("code_verifier", &pending.verifier),
            ("redirect_uri", &pending.redirect),
            ("resource", RESOURCE),
        ])
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| failed())?
        .json()
        .await
        .map_err(|_| failed())?;
    verify_scope(&token)?;
    let keys: Value = app
        .http_client
        .get("https://auth.openai.com/.well-known/jwks.json")
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| failed())?
        .json()
        .await
        .map_err(|_| failed())?;
    let identity = claims(
        token.id_token.as_deref().ok_or_else(failed)?,
        &keys,
        &client,
        &pending.nonce,
    )?;
    let subject = hash(identity["sub"].as_str().ok_or_else(failed)?);
    if pending.registration.is_some_and(|r| r.1 != subject) {
        return Err(failed());
    }
    let models: Value = app
        .http_client
        .get(format!("{RESOURCE}/models"))
        .bearer_auth(&token.access_token)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| failed())?
        .json()
        .await
        .map_err(|_| failed())?;
    let model = models["models"]
        .as_array()
        .ok_or_else(failed)?
        .iter()
        .find(|m| m["visibility"] == "list")
        .and_then(|m| m["slug"].as_str())
        .ok_or_else(failed)?
        .to_string();
    sqlx::query("UPDATE agent_registration SET client=?,subject_hash=? WHERE slot=1")
        .bind(&client)
        .bind(subject)
        .execute(&app.db)
        .await?;
    Ok(Session {
        client,
        label: identity["email"].as_str().unwrap_or("ChatGPT").into(),
        expires: Utc::now().timestamp() + token.expires_in,
        token,
        model,
    })
}

pub async fn callback(
    State(app): State<AppState>,
    Query(cb): Query<Callback>,
) -> impl IntoResponse {
    let mut account = app.chatgpt.lock().await;
    let message = if account
        .pending
        .as_ref()
        .is_some_and(|p| p.state == cb.state)
    {
        let pending = account.pending.take().unwrap();
        match exchange(&app, pending, cb).await {
            Ok(session) => {
                account.session = Some(session);
                "ChatGPT est connecté à QuiCut. Vous pouvez fermer cet onglet."
            }
            Err(_) => {
                "Connexion refusée ou incomplète. Vérifiez votre forfait et réessayez dans QuiCut."
            }
        }
    } else {
        "Demande expirée ou invalide."
    };
    (
        [
            ("cache-control", "no-store"),
            ("referrer-policy", "no-referrer"),
        ],
        message,
    )
}

pub async fn status(State(app): State<AppState>) -> Json<Value> {
    let account = app.chatgpt.lock().await;
    Json(json!({
        "account":account.session.as_ref().map(|s|&s.label),
        "model":account.session.as_ref().map(|s|&s.model),
        "pending":account.pending.as_ref().is_some_and(|p|p.expires>Utc::now().timestamp()),
        "freemodel":app.config.freemodel_api_key.is_some(),
        "claude":app.config.anthropic_api_key.is_some(),
        "gemini":app.config.gemini_api_key.is_some(),
        "port":app.config.port
    }))
}

pub async fn access(app: &AppState) -> AppResult<(String, String)> {
    let mut account = app.chatgpt.lock().await;
    let session = account
        .session
        .as_mut()
        .ok_or_else(|| AppError::Unavailable("Connectez votre compte ChatGPT.".into()))?;
    if session.expires <= Utc::now().timestamp() + 60 {
        let refresh = session.token.refresh_token.as_deref().ok_or_else(failed)?;
        let mut token: Tokens = app
            .http_client
            .post(TOKEN)
            .form(&[
                ("grant_type", "refresh_token"),
                ("client_id", &session.client),
                ("refresh_token", refresh),
                ("resource", RESOURCE),
            ])
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|_| failed())?
            .json()
            .await
            .map_err(|_| failed())?;
        if token.scope.is_none() {
            token.scope.clone_from(&session.token.scope);
        }
        verify_scope(&token)?;
        if token.refresh_token.is_none() {
            token.refresh_token = session.token.refresh_token.take();
        }
        session.expires = Utc::now().timestamp() + token.expires_in;
        session.token = token;
    }
    Ok((session.token.access_token.clone(), session.model.clone()))
}

async fn revoke(app: &AppState, session: &Session) -> Option<()> {
    let refresh = session.token.refresh_token.as_deref()?;
    let config: Value = app
        .http_client
        .get("https://auth.openai.com/.well-known/openid-configuration")
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()?;
    let url = Url::parse(config["revocation_endpoint"].as_str()?).ok()?;
    if url.origin().ascii_serialization() != "https://auth.openai.com" {
        return None;
    }
    for delay in [0, 500] {
        tokio::time::sleep(Duration::from_millis(delay)).await;
        let response = app
            .http_client
            .post(url.clone())
            .form(&[
                ("token", refresh),
                ("token_type_hint", "refresh_token"),
                ("client_id", &session.client),
            ])
            .send()
            .await;
        if response.is_ok_and(|r| r.status() == 200) {
            return Some(());
        }
    }
    None
}
pub async fn logout(State(app): State<AppState>) -> Json<Value> {
    let mut account = app.chatgpt.lock().await;
    account.pending = None;
    let old = account.session.take();
    drop(account);
    let revoked = match old {
        Some(s) => revoke(&app, &s).await.is_some(),
        None => true,
    };
    Json(json!({"revoked":revoked}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identity_alone_does_not_enable_inference() {
        let mut token = Tokens {
            access_token: "t".into(),
            expires_in: 3600,
            id_token: None,
            refresh_token: None,
            scope: Some("openid profile email".into()),
        };
        assert!(verify_scope(&token).is_err());
        token.scope = Some(format!("openid {SCOPE}"));
        assert!(verify_scope(&token).is_ok());
        token.expires_in = 0;
        assert!(verify_scope(&token).is_err());
    }
    #[test]
    fn unsigned_id_tokens_are_rejected() {
        let header = B64.encode(br#"{"alg":"none","kid":"test"}"#);
        assert!(claims(
            &format!("{header}.e30."),
            &json!({"keys":[]}),
            "client",
            "nonce"
        )
        .is_err());
    }
}
