!macro customInstall
  ; allow other computers on the private network to open the app (view only)
  nsExec::Exec 'netsh advfirewall firewall delete rule name="EL Rashed"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="EL Rashed" dir=in action=allow program="$INSTDIR\EL Rashed.exe" enable=yes profile=private'
!macroend
!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="EL Rashed"'
!macroend
