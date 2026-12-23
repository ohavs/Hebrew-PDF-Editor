; Up to 0.5.0 the app was called "Hebrew PDF Editor". Installing over it stays in
; its folder: PDF files that open here, and what is pinned, point to the program.
!define OLDNAME "Hebrew PDF Editor"

!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R0 SHCTX "${WINDOWSUNINSTKEY}\${OLDNAME}" "UninstallString"
  ${If} $R0 != ""
    StrCpy $R1 $INSTDIR
    StrCpy $R0 $R0 -1 1 ; without the quotes around it
    ${GetParent} $R0 $INSTDIR
    SetOutPath $INSTDIR
    RMDir $R1 ; made a moment ago, and empty
  ${EndIf}
!macroend

!macro TakeOverShortcut folder
  Rename "${folder}\${OLDNAME}.lnk" "${folder}\${PRODUCTNAME}.lnk"
  Delete "${folder}\${OLDNAME}.lnk" ; still there when the new one was already made
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R0 SHCTX "${WINDOWSUNINSTKEY}\${OLDNAME}" "UninstallString"
  ${If} $R0 != ""
    !insertmacro TakeOverShortcut "$SMPROGRAMS"
    !insertmacro TakeOverShortcut "$DESKTOP"
    DeleteRegKey SHCTX "${MANUKEY}\${OLDNAME}"
    DeleteRegKey SHCTX "${WINDOWSUNINSTKEY}\${OLDNAME}"
    ReadRegStr $R0 HKCU "Software\Hebrew PDF Editor\Capabilities" "ApplicationName"
    ${If} $R0 != ""
      WriteRegStr HKCU "Software\Hebrew PDF Editor\Capabilities" "ApplicationName" "${PRODUCTNAME}"
    ${EndIf}
    !insertmacro UPDATEFILEASSOC ; or Windows goes on showing the old icon
  ${EndIf}
!macroend

; What default_app.rs wrote goes with the app, but not when it is only updated.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\RegisteredApplications" "Hebrew PDF Editor"
    DeleteRegKey HKCU "Software\Hebrew PDF Editor\Capabilities"
    DeleteRegKey HKCU "Software\Classes\HebrewPdfEditor.pdf"
  ${EndIf}
!macroend
