; The heads that peek up from behind the taskbar (installer/Peek.cs) do the asking. They only show when a person
; opens the installer: an update runs with /S and never gets here. If they can't start, or stop before an answer,
; the ordinary windows appear instead.
!macro customInit
  Var /GLOBAL heads ; the running heads, or empty
  StrCpy $heads ""
  ${ifNot} ${Silent}
  ${andIfNot} ${isUpdated}
  ${andIfNot} ${UAC_IsInnerInstance}
  ${andIf} $hasPerMachineInstallation != "1" ; replacing a copy for all users needs the windows that ask for an administrator
    InitPluginsDir
    SetOutPath $PLUGINSDIR ; not in the folder the app goes to, or it could not be replaced
    File "/oname=$PLUGINSDIR\CrewSyncSetup.exe" "${PROJECT_DIR}\dist-electron\peek.exe"
    System::Call 'kernel32::GetCurrentProcessId() i.r3'
    ${StdUtils.ExecShellWaitEx} $1 $heads "$PLUGINSDIR\CrewSyncSetup.exe" "open" '"$PLUGINSDIR" "$INSTDIR" ${APP_64_UNPACKED_SIZE} $3'
    ${if} $1 == "ok"
      StrCpy $4 $heads "" 6 ; it comes as "hProc:" and the number
      StrCpy $4 "0x$4"
      ${do}
        Sleep 60
        System::Call 'kernel32::WaitForSingleObject(p r4, i 0) i.r1' ; before looking for an answer, so a last one is not missed
        ${if} ${FileExists} "$PLUGINSDIR\no.txt"
          ${StdUtils.WaitForProcEx} $1 $heads
          SetOutPath $TEMP ; so its own temporary folder can go too
          RMDir "$INSTDIR" ; only goes if it is empty
          SetErrorLevel 1
          Quit
        ${endif}
        ${if} ${FileExists} "$PLUGINSDIR\go.txt"
          FileOpen $2 "$PLUGINSDIR\go.txt" r
          FileReadUTF16LE $2 $0
          FileClose $2
          ${if} $0 != $INSTDIR
            RMDir "$INSTDIR"
            StrCpy $INSTDIR $0
          ${endif}
          SetSilent silent
          ${exitDo}
        ${endif}
        ${if} $1 != 258 ; no longer running
          StrCpy $heads ""
          ${exitDo}
        ${endif}
      ${loop}
    ${else}
      StrCpy $heads ""
    ${endif}
    SetOutPath $INSTDIR
  ${endif}
!macroend

; Everything is in place. Tell the heads what to open, and stay until they have gone.
!macro customInstall
  ${if} $heads != ""
    FileOpen $2 "$PLUGINSDIR\done.part" w
    FileWriteUTF16LE $2 "$launchLink"
    FileClose $2
    Rename "$PLUGINSDIR\done.part" "$PLUGINSDIR\done.txt"
    ${StdUtils.WaitForProcEx} $1 $heads
  ${endif}
!macroend

; Uninstalling for good (not the uninstall step inside an update) also stops Windows opening crewsync:// links.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\crewsync"
  ${endIf}
!macroend
