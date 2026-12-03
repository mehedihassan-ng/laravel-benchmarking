//! Benchmark endpoints. Every framework in this repo exposes the same four.

use laravel::pagination::Paginator;
use laravel::prelude::*;
use serde::Serialize;
use serde_json::{Value, json};

use crate::models::Chirp;

/// GET /api/v1/ping — smallest possible JSON response (framework overhead).
pub async fn ping() -> Json<Value> {
    Json(json!({ "message": "pong" }))
}

#[derive(Serialize)]
pub struct Item {
    id: u32,
    name: String,
    email: String,
    active: bool,
    score: f64,
    tags: [&'static str; 3],
}

/// GET /api/v1/json — serialize 50 in-memory objects (no database).
pub async fn json_items() -> Json<Vec<Item>> {
    let items = (1..=50u32)
        .map(|i| Item {
            id: i,
            name: format!("User {i}"),
            email: format!("user{i}@example.com"),
            active: i % 2 == 0,
            score: f64::from(i) * 1.5,
            tags: ["alpha", "beta", "gamma"],
        })
        .collect();

    Json(items)
}

/// GET /api/v1/chirps?page=N — 50 per page, author eager-loaded, newest first.
pub async fn chirps_index() -> laravel::Result<Json<Paginator<Chirp>>> {
    let chirps = Chirp::query()
        .with(Chirp::author)
        .order_by(Chirp::id.desc())
        .paginate(50)
        .await?;

    Ok(Json(chirps))
}

/// GET /api/v1/chirps/{chirp} — single row by id with its author (404 if missing).
pub async fn chirps_show(mut chirp: Chirp) -> laravel::Result<Json<Chirp>> {
    chirp.load(Chirp::author).await?;

    Ok(Json(chirp))
}
