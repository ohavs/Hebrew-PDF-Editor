; What default_app.rs wrote goes with the app, but not when it is only updated.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\RegisteredApplications" "Hebrew PDF Editor"
    DeleteRegKey HKCU "Software\Hebrew PDF Editor\Capabilities"
    DeleteRegKey HKCU "Software\Classes\HebrewPdfEditor.pdf"
  ${EndIf}
!macroend
