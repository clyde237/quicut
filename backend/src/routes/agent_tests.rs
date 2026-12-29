use super::*;
use crate::{app::services::storage_service::StorageService, config::AppConfig};
use axum::{
    body::{to_bytes, Body},
    extract::ConnectInfo,
    http::{Request, StatusCode},
};
use serde_json::Value;
use std::net::SocketAddr;
use tower::ServiceExt;

async fn router() -> Router {
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    for _ in 0..2 {
        sqlx::raw_sql(include_str!("../../migrations/001_init.sql"))
            .execute(&pool)
            .await
            .unwrap();
    }
    let mut config = AppConfig::from_env();
    config.port = 8080;
    config.freemodel_api_key = None;
    build_router(AppState::new(
        pool,
        config,
        StorageService::new("unused".into()),
    ))
}
fn post(path: &str, body: Value) -> Request<Body> {
    Request::post(path)
        .header("host", "127.0.0.1:8080")
        .header("content-type", "application/json")
        .extension(ConnectInfo(
            "127.0.0.1:40000".parse::<SocketAddr>().unwrap(),
        ))
        .body(Body::from(body.to_string()))
        .unwrap()
}
async fn body(response: axum::response::Response) -> Value {
    serde_json::from_slice(&to_bytes(response.into_body(), 65536).await.unwrap()).unwrap()
}

#[tokio::test]
async fn login_rotates_state_and_pkce_but_keeps_host_id() {
    let app = router().await;
    let mut attempts = vec![];
    for _ in 0..2 {
        let res = app
            .clone()
            .oneshot(post("/api/assistant/login", json!({})))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let data = body(res).await;
        let url = reqwest::Url::parse(data["url"].as_str().unwrap()).unwrap();
        assert_eq!(url.host_str(), Some("auth.openai.com"));
        let params = url
            .query_pairs()
            .into_owned()
            .collect::<std::collections::HashMap<_, _>>();
        assert_eq!(
            params["redirect_uri"],
            "http://127.0.0.1:8080/auth/callback"
        );
        assert_eq!(params["client_id"], "dynamic_agent_client");
        assert_eq!(params["code_challenge_method"], "S256");
        assert_eq!(params["code_challenge"].len(), 43);
        assert!(!params.contains_key("code_verifier"));
        assert!(params["scope"].contains("chatgpt.tokens.use.direct"));
        attempts.push(params);
    }
    for key in ["state", "nonce", "code_challenge"] {
        assert_ne!(attempts[0][key], attempts[1][key]);
    }
    assert_eq!(
        attempts[0]["ext_agent_host_id"],
        attempts[1]["ext_agent_host_id"]
    );
    let response = app
        .oneshot(post("/api/assistant/logout", json!({})))
        .await
        .unwrap();
    assert_eq!(body(response).await["revoked"], true);
}

#[tokio::test]
async fn mcp_negotiates_a_session_but_cannot_edit_without_pairing() {
    let app = router().await;
    let request = |method: &str, params: Value| {
        post(
            "/api/assistant/mcp",
            json!({"jsonrpc":"2.0","method":method,"id":1,"params":params}),
        )
    };
    let init = app
        .clone()
        .oneshot(request(
            "initialize",
            json!({"protocolVersion":"2025-06-18"}),
        ))
        .await
        .unwrap();
    let session = init.headers()["mcp-session-id"].clone();
    assert_eq!(body(init).await["result"]["protocolVersion"], "2025-06-18");
    let list = app
        .clone()
        .oneshot(request("tools/list", json!({})))
        .await
        .unwrap();
    assert_eq!(
        body(list).await["result"]["tools"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    let mut edit = request(
        "tools/call",
        json!({"name":"quicut_edit","arguments":{"actions":[]}}),
    );
    edit.headers_mut().insert("mcp-session-id", session);
    assert_eq!(
        body(app.oneshot(edit).await.unwrap()).await["result"]["isError"],
        true
    );
}

#[tokio::test]
async fn rejects_foreign_origins_and_never_falls_back_to_another_provider() {
    let app = router().await;
    let data = json!({"context":{},"messages":[{"role":"user","content":"Montage"}]});
    let mut req = post("/api/assistant/chat", data.clone());
    req.headers_mut()
        .insert("origin", "https://foreign.example".parse().unwrap());
    assert_eq!(
        app.clone().oneshot(req).await.unwrap().status(),
        StatusCode::FORBIDDEN
    );
    let mut req = post("/api/assistant/chat", data);
    req.headers_mut()
        .insert("origin", "http://localhost:5173".parse().unwrap());
    assert_eq!(
        app.oneshot(req).await.unwrap().status(),
        StatusCode::SERVICE_UNAVAILABLE
    );
}
