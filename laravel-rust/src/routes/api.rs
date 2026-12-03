use laravel::prelude::*;
use serde_json::json;

use crate::http::handlers::bench;

pub fn routes(route: &mut Router) {
    route.get("/version", async || Json(json!({ "laravel": laravel::VERSION })));

    route.get("/ping", bench::ping);
    route.get("/json", bench::json_items);
    route.get("/chirps", bench::chirps_index);
    route.get("/chirps/{chirp}", bench::chirps_show);

    route.fallback(async || laravel::abort(404));
}
