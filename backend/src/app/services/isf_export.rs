//! Conversion des effets ISF (Interactive Shader Format) vers le format
//! « hook » de libplacebo/mpv, utilisé par le filtre FFmpeg `libplacebo`.
//!
//! L'aperçu applique le shader GLSL d'origine en WebGL2 ; à l'export, seuls
//! les shaders mono-passe sans vertex shader personnalisé peuvent être
//! convertis fidèlement. La conversion est volontairement conservatrice :
//! toute construction non prise en charge renvoie une erreur et l'effet est
//! ignoré à l'export (le reste du rendu n'est pas impacté).

use serde_json::Value;
use std::collections::HashMap;

struct IsfInput {
    name: String,
    kind: String,
    default: Option<Value>,
}

/// Extrait l'en-tête JSON d'un shader ISF.
fn parse_header(source: &str) -> Result<Value, String> {
    let start = source
        .find("/*")
        .ok_or_else(|| "en-tête ISF introuvable".to_string())?;
    let end = source[start + 2..]
        .find("*/")
        .map(|i| start + 2 + i)
        .ok_or_else(|| "en-tête ISF non terminé".to_string())?;
    let inner = &source[start + 2..end];
    let first = inner
        .find('{')
        .ok_or_else(|| "en-tête ISF invalide".to_string())?;
    let last = inner
        .rfind('}')
        .ok_or_else(|| "en-tête ISF invalide".to_string())?;
    if last <= first {
        return Err("en-tête ISF invalide".to_string());
    }
    serde_json::from_str(&inner[first..=last])
        .map_err(|e| format!("en-tête ISF illisible : {}", e))
}

fn as_f64(value: Option<&Value>) -> f64 {
    match value {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::Bool(b)) => {
            if *b {
                1.0
            } else {
                0.0
            }
        }
        _ => 0.0,
    }
}

fn as_bool(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) != 0.0,
        _ => false,
    }
}

fn as_vec(value: Option<&Value>, len: usize, fallback: f64) -> Vec<f64> {
    let mut out = vec![fallback; len];
    if let Some(Value::Array(items)) = value {
        for (i, item) in items.iter().take(len).enumerate() {
            out[i] = item.as_f64().unwrap_or(fallback);
        }
    }
    out
}

/// Formate un flottant en littéral GLSL valide (toujours un point décimal).
fn glsl_float(value: f64) -> String {
    if !value.is_finite() {
        return "0.0".to_string();
    }
    let formatted = format!("{:.6}", value);
    let trimmed = formatted.trim_end_matches('0').trim_end_matches('.');
    if trimmed.is_empty() || trimmed == "-0" {
        "0.0".to_string()
    } else if trimmed.contains('.') {
        trimmed.to_string()
    } else {
        format!("{}.0", trimmed)
    }
}

/// Renomme l'entrée `void main(...)` en `void isfMain()`.
fn rename_entry_point(body: &str) -> String {
    let Some(pos) = body.find("void main") else {
        return body.to_string();
    };
    let Some(paren) = body[pos..].find('(') else {
        return body.to_string();
    };
    let Some(close) = body[pos + paren..].find(')') else {
        return body.to_string();
    };
    let end = pos + paren + close + 1;
    let mut out = String::with_capacity(body.len() + 8);
    out.push_str(&body[..pos]);
    out.push_str("void isfMain()");
    out.push_str(&body[end..]);
    out
}

fn input_value<'a>(
    input: &'a IsfInput,
    params: &'a HashMap<String, Value>,
) -> Option<&'a Value> {
    params.get(&input.name).or(input.default.as_ref())
}

/// Génère un shader « hook » libplacebo à partir d'un effet ISF mono-passe.
///
/// `params` contient les valeurs courantes des paramètres exposés ; les
/// valeurs manquantes reprennent les `DEFAULT` de l'en-tête ISF.
pub fn build_hook_shader(
    source: &str,
    params: &HashMap<String, Value>,
) -> Result<String, String> {
    let header = parse_header(source)?;

    if header.get("IMPORTED").is_some() {
        return Err("shader ISF importé : non exportable".to_string());
    }

    let pass_count = header
        .get("PASSES")
        .and_then(|v| v.as_array())
        .map(|passes| passes.len())
        .unwrap_or(0);
    if pass_count > 1 {
        return Err(format!(
            "shader ISF multi-passes ({}) : aperçu uniquement",
            pass_count
        ));
    }

    let inputs: Vec<IsfInput> = header
        .get("INPUTS")
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    Some(IsfInput {
                        name: item.get("NAME")?.as_str()?.to_string(),
                        kind: item.get("TYPE")?.as_str()?.to_string(),
                        default: item.get("DEFAULT").cloned(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    // Une seule texture d'entrée est supportée (inputImage).
    let image_inputs: Vec<&IsfInput> = inputs.iter().filter(|i| i.kind == "image").collect();
    if image_inputs.iter().any(|i| i.name != "inputImage") {
        return Err("entrées image multiples : aperçu uniquement".to_string());
    }
    if inputs
        .iter()
        .any(|i| matches!(i.kind.as_str(), "audio" | "audioFFT" | "event"))
    {
        return Err("entrées audio/événement : non exportable".to_string());
    }

    let mut out = String::new();
    out.push_str("//!HOOK MAIN\n");
    out.push_str("//!BIND HOOKED\n");
    out.push_str("//!DESC QuiCut ISF effect\n");
    out.push('\n');

    for input in &inputs {
        if input.kind == "image" {
            continue;
        }
        let value = input_value(input, params);
        match input.kind.as_str() {
            "bool" => out.push_str(&format!(
                "const bool {} = {};\n",
                input.name,
                if as_bool(value) { "true" } else { "false" }
            )),
            "long" => out.push_str(&format!(
                "const int {} = {};\n",
                input.name,
                as_f64(value).round() as i64
            )),
            "color" => {
                let rgba = as_vec(value, 4, 1.0);
                out.push_str(&format!(
                    "const vec4 {} = vec4({}, {}, {}, {});\n",
                    input.name,
                    glsl_float(rgba[0]),
                    glsl_float(rgba[1]),
                    glsl_float(rgba[2]),
                    glsl_float(rgba[3]),
                ));
            }
            "point2D" => {
                let xy = as_vec(value, 2, 0.5);
                out.push_str(&format!(
                    "const vec2 {} = vec2({}, {});\n",
                    input.name,
                    glsl_float(xy[0]),
                    glsl_float(xy[1]),
                ));
            }
            _ => out.push_str(&format!(
                "const float {} = {};\n",
                input.name,
                glsl_float(as_f64(value))
            )),
        }
    }

    out.push_str("#define isf_FragNormCoord vec2(HOOKED_pos.x, 1.0 - HOOKED_pos.y)\n");
    out.push_str("#define RENDERSIZE vec2(HOOKED_size)\n");
    out.push_str("#define TIME 0.0\n");
    out.push_str("#define TIMEDELTA 0.0\n");
    out.push_str("#define FRAMEINDEX 0\n");
    out.push_str("#define PASSINDEX 0\n");
    out.push_str("#define IMG_SIZE(t) vec2(HOOKED_size)\n");
    out.push_str("#define IMG_THIS_PIXEL(t) HOOKED_tex(HOOKED_pos)\n");
    out.push_str("#define IMG_THIS_NORM_PIXEL(t) HOOKED_tex(HOOKED_pos)\n");
    out.push_str("#define IMG_NORM_PIXEL(t, uv) HOOKED_tex(vec2((uv).x, 1.0 - (uv).y))\n");
    out.push_str("#define IMG_PIXEL(t, px) HOOKED_tex(vec2((px).x / RENDERSIZE.x, 1.0 - (px).y / RENDERSIZE.y))\n");
    out.push_str("vec4 isf_outColor = vec4(0.0);\n");
    out.push('\n');

    let body = match source.find("*/") {
        Some(idx) => &source[idx + 2..],
        None => source,
    };
    let body = body.replace("gl_FragColor", "isf_outColor");
    let body = rename_entry_point(&body);
    out.push_str(&body);
    out.push('\n');
    out.push_str("vec4 hook() { isfMain(); return isf_outColor; }\n");

    Ok(out)
}

/// Petite empreinte FNV-1a pour nommer les fichiers de shaders générés.
pub fn hash_shader(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in input.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:016x}", hash)
}

#[cfg(test)]
mod tests {
    use super::*;

    const VIBRANCE: &str = r#"/*{
        "CREDIT": "by zoidberg",
        "ISFVSN": "2",
        "INPUTS": [
            { "NAME": "inputImage", "TYPE": "image" },
            { "NAME": "vibrance", "TYPE": "float", "MIN": -0.25, "MAX": 0.6, "DEFAULT": 0.0 }
        ]
    }*/
    void main() {
        vec4 c = IMG_THIS_PIXEL(inputImage);
        c.rgb += vibrance;
        gl_FragColor = c;
    }
    "#;

    #[test]
    fn test_build_hook_shader() {
        let mut params = HashMap::new();
        params.insert("vibrance".to_string(), serde_json::json!(0.35));
        let hook = build_hook_shader(VIBRANCE, &params).unwrap();

        assert!(hook.starts_with("//!HOOK MAIN"));
        assert!(hook.contains("//!BIND HOOKED"));
        assert!(hook.contains("const float vibrance = 0.35;"));
        assert!(hook.contains("#define IMG_THIS_PIXEL(t) HOOKED_tex(HOOKED_pos)"));
        assert!(hook.contains("vec4 hook() { isfMain(); return isf_outColor; }"));
        assert!(hook.contains("isf_outColor = c;"));
        assert!(!hook.contains("void main"));
        assert!(!hook.contains("gl_FragColor ="));
    }

    #[test]
    fn test_build_hook_shader_defaults() {
        let hook = build_hook_shader(VIBRANCE, &HashMap::new()).unwrap();
        assert!(hook.contains("const float vibrance = 0.0;"));
    }

    #[test]
    fn test_rejects_multipass() {
        let source = r#"/*{ "INPUTS": [ { "NAME": "inputImage", "TYPE": "image" } ],
            "PASSES": [ { "TARGET": "a" }, {} ] }*/
            void main() { gl_FragColor = IMG_THIS_PIXEL(inputImage); }"#;
        let err = build_hook_shader(source, &HashMap::new()).unwrap_err();
        assert!(err.contains("multi-passes"));
    }

    #[test]
    fn test_hash_shader_is_stable() {
        assert_eq!(hash_shader("abc"), hash_shader("abc"));
        assert_ne!(hash_shader("abc"), hash_shader("abd"));
    }
}
