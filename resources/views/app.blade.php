<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="utf-8">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no">
    <meta name="csrf-token" content="{{ csrf_token() }}">

    <title>{{ config('app.name') }}</title>

    {{-- The loading screen is part of the page itself, so it shows before any script or style has arrived.
         components/AppLoader.tsx uses the same scene and styles. --}}
    <style>
        body { margin: 0; }
        .app-loader { display: grid; place-content: center; justify-items: center; gap: 18px; min-height: 100vh; min-height: 100dvh; background: var(--bg, #F8FAFC); color: var(--text-muted, #64748B); font: 600 14px Nunito, system-ui, sans-serif; }
        [data-theme="dark"] .app-loader { background: var(--bg, #0B1120); color: var(--text-muted, #A9BDD8); }
        .app-loader.is-page { min-height: 62vh; background: none; animation: loader-appear .25s ease .12s both; }
        .loader-scene { width: 200px; height: 150px; overflow: visible; }
        .is-page .loader-scene { width: 150px; height: 112px; }
        .loader-ground { stroke: currentColor; stroke-width: 3; stroke-linecap: round; opacity: .35; }
        .loader-crane { stroke: #F2B705; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
        .loader-crane-cab, .loader-hook rect { fill: #F2B705; }
        .loader-hook { transform-origin: 84px 26px; animation: loader-swing 2.8s ease-in-out infinite; }
        .loader-wall { fill: var(--primary, #2F87C7); }
        .loader-window { fill: #FFFFFF; opacity: .9; }
        .loader-floor { opacity: 0; animation: loader-build 2.8s cubic-bezier(.3, 1.3, .5, 1) infinite; animation-delay: calc(var(--floor) * .28s); }
        @keyframes loader-build { 0% { opacity: 0; transform: translateY(-26px); } 14%, 78% { opacity: 1; transform: none; } 90%, 100% { opacity: 0; transform: none; } }
        @keyframes loader-swing { 0%, 100% { transform: rotate(7deg); } 50% { transform: rotate(-7deg); } }
        @keyframes loader-appear { from { opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .loader-floor { opacity: 1; } .loader-floor, .loader-hook { animation: none; } }
    </style>
    <script>
        // The theme and brand of the last visit, so the loading screen does not flash in other colours.
        try {
            const theme = localStorage.getItem('construction-theme');
            const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
            document.documentElement.dataset.theme = dark ? 'dark' : 'light';
            const primary = JSON.parse(localStorage.getItem('construction-brand-profile:v1') || '{}')?.brand_colors?.primary;
            if (/^#[0-9a-f]{6}$/i.test(primary || '')) document.documentElement.style.setProperty('--primary', primary);
        } catch { /* first visit, or storage is blocked */ }
    </script>

    @viteReactRefresh
    @vite(['resources/js/src/main.tsx'])
</head>

<body>
    <noscript>
        <strong>This application requires JavaScript. Please enable it to continue.</strong>
    </noscript>

    <div id="app">
        <div class="app-loader" role="status" aria-label="Loading">
            <div id="loader-scene">@include('partials.loader-scene')</div>
        </div>
    </div>
</body>

</html>
