<?php

namespace App\Http\Controllers;

use App\Models\Chirp;
use Illuminate\Http\JsonResponse;
use Illuminate\Pagination\LengthAwarePaginator;

/**
 * Benchmark endpoints. Every framework in this repo exposes the same four.
 */
class BenchController extends Controller
{
    /** GET /api/v1/ping — smallest possible JSON response. */
    public function ping(): JsonResponse
    {
        return response()->json(['message' => 'pong']);
    }

    /** GET /api/v1/json — serialize 50 in-memory objects (no database). */
    public function json(): JsonResponse
    {
        $items = [];

        for ($i = 1; $i <= 50; $i++) {
            $items[] = [
                'id' => $i,
                'name' => "User {$i}",
                'email' => "user{$i}@example.com",
                'active' => $i % 2 === 0,
                'score' => $i * 1.5,
                'tags' => ['alpha', 'beta', 'gamma'],
            ];
        }

        return response()->json($items);
    }

    /** GET /api/v1/chirps?page=N — 50 per page, author eager-loaded, newest first. */
    public function chirpsIndex(): LengthAwarePaginator
    {
        return Chirp::with('author')->orderByDesc('id')->paginate(50);
    }

    /** GET /api/v1/chirps/{chirp} — one row with its author, or 404. */
    public function chirpsShow(Chirp $chirp): Chirp
    {
        return $chirp->load('author');
    }
}
