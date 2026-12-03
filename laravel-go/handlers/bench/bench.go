// Package bench holds the benchmark endpoints. Every framework in this repo
// exposes the same four.
package bench

import (
	"fmt"

	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
)

// Ping is GET /api/v1/ping — smallest possible JSON response.
func Ping(*web.Request) *web.Response {
	return web.JSON(map[string]string{"message": "pong"})
}

type item struct {
	ID     int      `json:"id"`
	Name   string   `json:"name"`
	Email  string   `json:"email"`
	Active bool     `json:"active"`
	Score  float64  `json:"score"`
	Tags   []string `json:"tags"`
}

// JSON is GET /api/v1/json — serialize 50 in-memory objects (no database).
func JSON(*web.Request) *web.Response {
	items := make([]item, 0, 50)
	for i := 1; i <= 50; i++ {
		items = append(items, item{
			ID:     i,
			Name:   fmt.Sprintf("User %d", i),
			Email:  fmt.Sprintf("user%d@example.com", i),
			Active: i%2 == 0,
			Score:  float64(i) * 1.5,
			Tags:   []string{"alpha", "beta", "gamma"},
		})
	}

	return web.JSON(items)
}

// ChirpsIndex is GET /api/v1/chirps?page=N — 50 per page, author eager-loaded.
func ChirpsIndex(r *web.Request) *web.Response {
	chirps, err := model.Query[models.Chirp]().
		With("author").
		OrderByDesc("id").
		Paginate(r, r.Page(50))
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(chirps)
}

// ChirpsShow is GET /api/v1/chirps/{chirp} — one row with its author, or 404.
func ChirpsShow(r *web.Request) *web.Response {
	chirp, err := model.Query[models.Chirp]().
		With("author").
		Find(r, r.PathValue("chirp"))
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(chirp)
}
