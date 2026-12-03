<?php

use App\Http\Controllers\BenchController;
use Illuminate\Support\Facades\Route;

Route::get('/ping', [BenchController::class, 'ping']);
Route::get('/json', [BenchController::class, 'json']);
Route::get('/chirps', [BenchController::class, 'chirpsIndex']);
Route::get('/chirps/{chirp}', [BenchController::class, 'chirpsShow']);
