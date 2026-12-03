package routes

import (
	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/routing"
	"go.laravel.com/web"

	"app/handlers/bench"
)

func API(route *routing.Router, cfg *config.Config) {
	route.Get("/version", version)

	route.Get("/ping", bench.Ping)
	route.Get("/json", bench.JSON)
	route.Get("/chirps", bench.ChirpsIndex)
	route.Get("/chirps/{chirp}", bench.ChirpsShow)
}

func version(*web.Request) *web.Response {
	return web.JSON(map[string]string{"laravel": laravel.Version})
}
