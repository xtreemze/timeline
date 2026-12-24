# macOS trackpad haptics pilot

Lūm is a browser/PWA application. The installed PWA cannot call AppKit. This opt-in, local-only WKWebView pilot demonstrates the native handoff using the same semantic timeline gesture owner as the web app. It is not a distributed, signed or notarized app, and does not provide production authentication or persistence. Use only a synthetic example project, never a private workspace or credentials.

## Run on a Mac with Xcode command line tools

In the repository root, install the locked dependencies and run the local server:

```sh
pnpm install --frozen-lockfile
pnpm dev --host 127.0.0.1 --port 4177 --strictPort
```

In another terminal, compile and execute the isolated pilot from the same checkout:

```sh
swiftc native/macos/TrackpadHaptics.swift native/macos/Pilot.swift -o /tmp/lum-haptics-pilot
/tmp/lum-haptics-pilot
```

The pilot is restricted to the exact loopback page and an ephemeral browser data store. The bridge admits enumerated semantic requests from only its active main frame, throttles at 80 ms, requires a physical primary button hold for long press/drag and never returns evidence of actual tactile delivery. AppKit chooses the appropriate performer and may suppress haptics per device or preferences.

With the trackpad: hold a visible timeline card until picked (480 ms), release after a further second, and verify exactly one physical pulse, no reader and no second activation even on deeper pressure. Quick click another card and verify selection feedback and normal reader behavior. Move before 480 ms and verify the timeline pans instead of picking, without a long-press pulse. Repeat with feedback disabled and verify interaction remains functional. The browser test checks callback behavior only; physical feel and Force Click sequencing require the real trackpad.

## Native policy test (no hardware pulse)

```sh
swiftc native/macos/TrackpadHaptics.swift native/macos/TrackpadHapticsTests.swift -o /tmp/lum-trackpad-gate-test
/tmp/lum-trackpad-gate-test
```

Only direct timeline hold and selection are wired into the native pilot at present. World drag, cluster, pinch and inertial feedback remain on the existing browser path; native expansion requires careful provenance with the world gesture owner and the globe interaction work, plus mobile and native packaging certification. Connect no arbitrary controller: gamepad haptics must use the particular originating gamepad.
