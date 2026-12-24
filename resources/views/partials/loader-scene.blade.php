<svg class="loader-scene" viewBox="0 0 200 150" fill="none" aria-hidden="true">
    <path class="loader-ground" d="M14 138H186" />
    <g class="loader-crane">
        <path d="M150 138V26M150 26H62M150 26l22 10v8M150 14v12M150 14 78 26M150 14l22 22M144 138h12" />
        <path class="loader-crane-cab" d="M144 30h12v11h-12z" />
        <g class="loader-hook"><path d="M84 26v20" /><rect x="74" y="46" width="20" height="8" rx="2" /></g>
    </g>
    <g class="loader-floors">
        @foreach ([116, 94, 72, 50] as $index => $y)
            <g class="loader-floor" style="--floor: {{ $index }}">
                <rect class="loader-wall" x="48" y="{{ $y }}" width="72" height="20" rx="3" />
                @foreach ([56, 72, 88, 104] as $x)
                    <rect class="loader-window" x="{{ $x }}" y="{{ $y + 6 }}" width="8" height="8" rx="1.5" />
                @endforeach
            </g>
        @endforeach
    </g>
</svg>
