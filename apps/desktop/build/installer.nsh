; Uninstalling for good (not the uninstall step inside an update) also stops Windows opening crewsync:// links.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\crewsync"
  ${endIf}
!macroend
