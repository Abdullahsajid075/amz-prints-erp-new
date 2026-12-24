; Installs for the signed-in Windows user, so it needs no administrator password.
; The ERP data is kept outside the program folder and survives updates and uninstalling.
#ifndef Version
  #define Version "1.0.0"
#endif

[Setup]
AppId={{6C1B7B8E-6E1D-4B47-9F0B-0A3B5C7E21D4}
AppName=AMZ ERP Local
AppVersion={#Version}
AppPublisher=AMZ Prints
DefaultDirName={localappdata}\Programs\AMZ ERP Local
PrivilegesRequired=lowest
DisableDirPage=yes
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\out
OutputBaseFilename=AMZ-ERP-Local-Setup
SetupIconFile=amz-erp.ico
UninstallDisplayIcon={app}\AMZ ERP.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[InstallDelete]
Type: filesandordirs; Name: "{app}\api"
Type: filesandordirs; Name: "{app}\lib"
Type: filesandordirs; Name: "{app}\node_modules"
Type: filesandordirs; Name: "{app}\web"
Type: filesandordirs; Name: "{app}\runtime"

[Files]
Source: "..\out\app\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{autodesktop}\AMZ ERP Local"; Filename: "{app}\AMZ ERP.exe"
Name: "{autoprograms}\AMZ ERP Local"; Filename: "{app}\AMZ ERP.exe"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "AMZ ERP Local"; ValueData: """{app}\AMZ ERP.exe"" --background"; Flags: uninsdeletevalue

[Run]
Filename: "{app}\AMZ ERP.exe"; Description: "AMZ ERP kholein"; Flags: postinstall nowait skipifsilent

[Code]
function StopErp(): Boolean;
var
  Code: Integer;
begin
  Result := True;
  if FileExists(ExpandConstant('{app}\AMZ ERP.exe')) then
    Result := Exec(ExpandConstant('{app}\AMZ ERP.exe'), '--stop', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if not StopErp() then
    Result := 'ERP abhi kaam kar raha hai. Ek minute baad dobara koshish karein.';
end;

function InitializeUninstall(): Boolean;
begin
  Result := StopErp();
  if not Result then
    MsgBox('ERP abhi kaam kar raha hai. Ek minute baad dobara koshish karein.', mbError, MB_OK);
end;
