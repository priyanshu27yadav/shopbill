<?php

use Illuminate\Support\Facades\Route;

// Dedicated lightweight health endpoint
Route::get('/healthz', fn () => response('OK', 200)->header('Content-Type', 'text/plain'));

// Fallback route to serve uploaded public storage files (logos, QR codes) in packaged desktop mode
Route::get('/storage/{path}', function (string $path) {
    $base = realpath(storage_path('app/public'));
    $full = $base ? realpath($base . DIRECTORY_SEPARATOR . $path) : false;
    if (!$base || !$full || !str_starts_with($full, $base) || !is_file($full)) {
        abort(404);
    }
    return response()->file($full);
})->where('path', '.*');

// Production SPA Fallback Route
Route::get('/{any?}', function () {
    $spa = public_path('index.html');
    if (file_exists($spa)) {
        return response()->file($spa);
    }
    return response()->json([
        'app' => 'SHOPBILL - Complete Retail Billing Software',
        'version' => '1.0.0',
        'status' => 'API Online',
    ]);
})->where('any', '^(?!api|healthz|up|storage).*$');
