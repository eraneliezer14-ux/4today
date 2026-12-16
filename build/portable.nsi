!include "common.nsh"
!include "extractAppPackage.nsh"

# 4today launcher.
# The first start unpacks the app once into %LOCALAPPDATA%\4today-runtime\<build id> (with a splash picture);
# every later start reuses that folder, so the app opens quickly.
# Tasks and settings are NOT kept here: they live in %APPDATA%\4today.

CRCCheck off
WindowIcon Off
AutoCloseWindow True
RequestExecutionLevel ${REQUEST_EXECUTION_LEVEL}

!define RUNTIME_ROOT "$LOCALAPPDATA\4today-runtime"

Var ready
Var splash

Function .onInit
  !insertmacro check64BitAndSetRegView
  StrCpy $INSTDIR "${RUNTIME_ROOT}\${UNPACK_DIR_NAME}"
  StrCpy $ready "0"
  StrCpy $splash "0"
  # automated tests: no splash picture on the person's screen
  ReadEnvStr $R4 FOURTODAY_TEST_SCREEN
  ${If} $R4 != ""
    SetSilent silent
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\ready.txt"
  ${AndIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${AndIf} ${FileExists} "$INSTDIR\resources\app.asar"
    StrCpy $ready "1"
    SetSilent silent
  ${EndIf}
FunctionEnd

Function .onGUIInit
  InitPluginsDir
  !ifdef SPLASH_IMAGE
    File /oname=$PLUGINSDIR\splash.bmp "${SPLASH_IMAGE}"
    BgImage::SetBg $PLUGINSDIR\splash.bmp
    BgImage::Redraw
    StrCpy $splash "1"
  !endif
FunctionEnd

Section
  HideWindow

  ${If} $ready != "1"
    # Only one launcher unpacks at a time; a second one waits for it.
    System::Call 'kernel32::CreateMutex(p 0, i 1, t "4today-unpack-lock") p .r9 ?e'
    Pop $R9
    ${If} $R9 == 183
      StrCpy $R8 0
      ${Do}
        Sleep 500
        IntOp $R8 $R8 + 1
        ${If} ${FileExists} "$INSTDIR\ready.txt"
          ${Break}
        ${EndIf}
      ${LoopUntil} $R8 > 240
    ${Else}
      RMDir /r "$INSTDIR"
      SetOutPath "$INSTDIR"
      !insertmacro extractEmbeddedAppPackage
      FileOpen $R7 "$INSTDIR\ready.txt" w
      FileWrite $R7 "ok"
      FileClose $R7

      # Remove folders left by older versions. A folder that is still in use (that version is open) cannot be
      # renamed, so it is left alone and removed on a later start.
      FindFirst $R5 $R6 "${RUNTIME_ROOT}\*"
      ${DoWhile} $R6 != ""
        ${If} $R6 != "."
        ${AndIf} $R6 != ".."
        ${AndIf} $R6 != "${UNPACK_DIR_NAME}"
          ClearErrors
          Rename "${RUNTIME_ROOT}\$R6" "${RUNTIME_ROOT}\old-$R6"
          ${IfNot} ${Errors}
            RMDir /r "${RUNTIME_ROOT}\old-$R6"
          ${EndIf}
        ${EndIf}
        FindNext $R5 $R6
      ${Loop}
      FindClose $R5
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r9)'
  ${EndIf}

  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_DIR", "$EXEDIR").r0'
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_FILE", "$EXEPATH").r0'
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_APP_FILENAME", "${APP_FILENAME}").r0'
  ${StdUtils.GetAllParameters} $R0 0

  SetOutPath "$INSTDIR"
  Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" $R0'

  !ifdef SPLASH_IMAGE
    ${If} $splash == "1"
      # keep the splash up while the window opens
      Sleep 1800
      BgImage::Destroy
    ${EndIf}
  !endif
  SetOutPath "$EXEDIR"
SectionEnd
