# Checkpoint — Ski-lift model readability in Skier mode (V285)

Date: 2026-12-02
Baseline: `app.v284.js`
Active project: `kortul/Grade_Optimizer`

## Symptom
Ski-lift support towers and station models appeared almost black in Skier mode.

## Diagnosis
The Skier performance profile disabled the complete `CameraOptics` pipeline. That bypassed the camera lens/color pass and OutputPass together with the expensive effects, changing the final appearance of dark imported FBX/PBR assets between scene modes.

## Change
- Preserve the user's CameraOptics enabled state.
- Keep the lens/color pass and OutputPass in the Skier render chain.
- Disable only Bloom and depth-of-field while skiing.
- Restore the original Bloom, Bokeh, lens-pass, and shadow-map states when leaving Skier mode.
- Keep the existing reduced pixel ratio and forest-update throttling.

## Validation
The project validator now checks that the lens/color pass remains available, expensive passes are bypassed, and saved pass states are restored.
A live browser screenshot comparison is still required to confirm the final visual result on the published resort scene.
