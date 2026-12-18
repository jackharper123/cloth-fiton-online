# Android floor placement

Use Chrome on a physical ARCore-supported phone with Google Play Services for AR installed and enabled. WebXR requires a secure context. See [Google’s WebXR requirements and USB forwarding guide](https://developers.google.com/ar/develop/webxr/requirements).

## Connect a phone

Use a trusted HTTPS deployment or a USB connection to the local developer machine.

1. Run `npm run dev -- --port 5174 --strictPort` if the local preview is stopped.
2. With USB debugging enabled, connect the phone and authorize the development computer. In desktop Chrome open `chrome://inspect/#devices`. Set up port forwarding from device port 5174 to `127.0.0.1:5174`. With Android platform tools you can instead use `adb reverse tcp:5174 tcp:5174`.
3. On the phone open [the forwarded fitting room](http://localhost:5174/). The phone has its own browser storage. Choose the measurements and garment there.
4. When finished, remove the forwarding rule or run `adb reverse --remove tcp:5174`. Restore the phone's USB debugging settings if you changed them.

## Use the fitting room

- Tap **View in AR** and allow the browser’s AR request. Move the phone slowly over a clear, well-lit floor. Aim about two metres away. A ring indicates a detected horizontal surface near the estimated floor.
- Tap **Place model**. The selected height sets the upright scale in metres. The scene stays at that location and the animations run in place. **Move** starts a new scan. The two rotation buttons adjust facing by 22.5° per tap.
- Use **Body** to change measurements or **Garments** for the wardrobe, physics, fit report, size, color and imports. Select an imported file before entering AR if the phone suspends the session while its file picker is open. The solver starts paused on external imports. Check units and placement before pressing **Simulate**.
- Switch among Idle, Walk, Run and Flex. Try Body fit, Tension and Stretch. Tap the fabric to inspect a point. Use **Exit AR** to return to orbit controls.
- Touch devices start in Live mode with two physics substeps. Fine mode, Fold contact and the drape studies can slow playback on phones.

## Validation and limits

The WebXR session requires local-floor tracking, plane hit testing and a DOM overlay. The app accepts upward-facing hits within 22 cm of the estimated floor and between 0.65 m and 6 m away horizontally. A tracking-origin reset triggers a new scan. The app uses a rigid offset with no scale multiplier, leaves the solver in metres, and does not model surrounding furniture or real-world occlusion.

Automated tests cover simulated XR session events and virtual scale. A physical check should compare a known standing height beside the placed model, walk around the model, change garments, switch motion and fit modes, move the placement and exit. Tracking drift, floor estimation, cloth intersections and phone performance can affect results.
