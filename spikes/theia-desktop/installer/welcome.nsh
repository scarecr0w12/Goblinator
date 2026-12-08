!macro customWelcomePage
  !define /redef MUI_BGCOLOR "F4ECDD"
  !define /redef MUI_TEXTCOLOR "362C20"
  !define MUI_WELCOMEPAGE_TITLE "Set up Goblinator"
  !define MUI_WELCOMEPAGE_TEXT "Install the Goblinator addon workbench.$\r$\n$\r$\nAfter installation, you can create an addon, import your development folder, and connect an optional LLM provider."
  !define MUI_FINISHPAGE_RUN_TEXT "Open Goblinator to set up a workspace"
  !insertmacro MUI_PAGE_WELCOME
!macroend
