@echo off
setlocal

for %%I in ("%~dp0..\..") do set "REPO_ROOT=%%~fI"

if not defined BLENDER_EXE set "BLENDER_EXE=blender"

if /I "%BLENDER_EXE%"=="blender" (
  where blender >nul 2>nul
  if errorlevel 1 goto :missing_blender
) else (
  if not exist "%BLENDER_EXE%" goto :missing_blender
)

pushd "%REPO_ROOT%"
echo.
echo Building Grade Optimizer GenAI Blender staging scene...
echo Source of truth: Maya exports in this repository.
echo.
"%BLENDER_EXE%" --background --python "blender\genai\build_genai_scene.py" -- --stage both
if errorlevel 1 goto :failed

echo.
echo Done: blender\genai\output\GradeOptimizer_GenAI.blend
echo Open that file in Blender and choose a camera in 90_AI_CAMERAS.
popd
pause
exit /b 0

:missing_blender
echo.
echo Blender was not found.
echo Add Blender to PATH or set BLENDER_EXE to the full blender.exe path.
echo Example:
echo   set BLENDER_EXE=C:\Program Files\Blender Foundation\Blender 4.5\blender.exe
echo.
pause
exit /b 1

:failed
echo.
echo Scene build failed. Read the Blender error messages above.
popd
pause
exit /b 1
