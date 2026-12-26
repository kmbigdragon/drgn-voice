; The app registers drgn:// links for itself when it runs. Uninstalling it, but
; not updating it, removes them again.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\drgn"
  ${endIf}
!macroend
