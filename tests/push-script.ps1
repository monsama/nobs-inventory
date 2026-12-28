# Tests of the push script's helpers, run with PowerShell 7 (pwsh tests/push-script.ps1). The script is loaded as functions
# only, and Lansweeper's tables are DataTables, so no database is needed.
$ErrorActionPreference = 'Stop'
$t = $null; $e = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot '..' 'scripts' 'Lansweeper-Push.ps1'), [ref]$t, [ref]$e)
# Only the functions: the script's own code would try to reach a database.
foreach ($f in $ast.FindAll({ $args[0] -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $false)) { . ([scriptblock]::Create($f.Extent.Text)) }
$fails = 0
function Check($name, $got, $want) { if ("$got" -ne "$want") { Write-Host "FAIL $name : got '$got' want '$want'"; $script:fails++ } else { Write-Host "ok   $name" } }

Check 'date from datetime' (Get-DateText ([datetime]'2027-03-31')) '2027-03-31'
Check 'date 1900 is none' (Get-DateText ([datetime]'1900-01-01')) ''
Check 'date text' (Get-DateText '2026-11-02 00:00:00') '2026-11-02'
Check 'date empty' (Get-DateText ([DBNull]::Value)) ''
Check 'role 1' (Get-RoleText 1) 'workstation'
Check 'role 3' (Get-RoleText 3) 'server'
Check 'role 5' (Get-RoleText 5) 'dc'
Check 'role null' (Get-RoleText ([DBNull]::Value)) ''
Check 'chassis notebook' (Get-ChassisText 10) 'notebook'
Check 'chassis desktop' (Get-ChassisText '3') 'desktop'
Check 'chassis unknown' (Get-ChassisText 99) ''
Check 'os: full name and version' (Get-OsText 'Microsoft Windows 10 Pro' '10.0.19045' 'Win 10') 'Windows 10 Pro (10.0.19045)'
Check 'os: full name without version' (Get-OsText 'Microsoft Windows Server 2022 Standard' '' 'Win 2022') 'Windows Server 2022 Standard'
Check 'os: short name when there is no full one' (Get-OsText '' '' 'Win 10') 'Win 10'
Check 'os: none' (Get-OsText $null $null $null) ''
Check 'first v4' (Get-FirstV4 'fe80::1, 10.1.1.5') '10.1.1.5'
Check 'first v4 none' (Get-FirstV4 '0.0.0.0') ''
Check 'first v6 global' (Get-FirstV6 '10.1.1.5, fe80::5%12, 2001:DB8::42') '2001:db8::42'
Check 'first v6 link-local only' (Get-FirstV6 'fe80::1, ::1') ''

# A fake connection: each command answers with the rows of a DataTable.
function New-Table($cols, $rows) { $dt = New-Object System.Data.DataTable; foreach ($c in $cols) { [void]$dt.Columns.Add($c) }; foreach ($r in $rows) { $row = $dt.NewRow(); $row.ItemArray = [object[]]$r; $dt.Rows.Add($row) }; return , $dt }
function New-Conn($dt) {
  $conn = [pscustomobject]@{ Table = $dt }
  $conn | Add-Member ScriptMethod CreateCommand {
    $cmd = [pscustomobject]@{ CommandText = ''; CommandTimeout = 0; Table = $this.Table }
    $cmd | Add-Member ScriptMethod ExecuteReader { return ,($this.Table.CreateDataReader()) }
    return $cmd
  }
  return $conn
}
$script:Cols = @{ tblNetwork = @{ assetid = 'AssetID'; ipaddress = 'IPAddress'; ipsubnet = 'IPSubnet'; defaultipgateway = 'DefaultIPGateway'; dnsserversearchorder = 'DNSServerSearchOrder'; dhcpenabled = 'DHCPEnabled'; ipenabled = 'IPEnabled' };
                  tsysIPLocations = @{ iplocation = 'IPLocation'; startip = 'StartIP'; endip = 'EndIP' } }
$nics = New-Table @('n__AssetID','n__IPAddress','n__IPSubnet','n__DefaultIPGateway','n__DNSServerSearchOrder','n__DHCPEnabled') @(
  @('7', '192.168.56.1', '255.255.255.0', '', '', 'False'),
  @('7', '10.10.20.42, fe80::5', '255.255.255.0, 64', '10.10.20.1', '10.10.1.5,10.10.1.6', 'True'))
$map = Get-AdapterByAsset (New-Conn $nics)
Check 'adapters read' $map['7'].Count 2
$nic = Select-Adapter $map['7'] '10.10.20.42'
Check 'adapter by ip: mask' $nic['mask'] '255.255.255.0'
Check 'adapter by ip: gateway' $nic['gateway'] '10.10.20.1'
Check 'adapter by ip: dns' $nic['dns'] '10.10.1.5, 10.10.1.6'
Check 'adapter by ip: dhcp' $nic['dhcp'] 'dhcp'
Check 'adapter fallback has gateway' (Select-Adapter $map['7'] '1.2.3.4')['gateway'] '10.10.20.1'
# The other adapters: the main one, virtual ones and link-local addresses are left out, each address once.
$all = @(
  @{ ip = '10.10.20.42'; name = 'Intel Ethernet I219-LM'; mac = 'aa:bb:cc:00:00:01'; mask = '255.255.255.0'; gateway = '10.10.20.1'; dhcp = 'dhcp' },
  @{ ip = '10.50.0.7'; name = 'Intel Wi-Fi 6 AX201'; mac = 'aa:bb:cc:00:00:02'; mask = '255.255.0.0'; gateway = ''; dhcp = 'dhcp' },
  @{ ip = '10.50.0.7'; name = 'Intel Wi-Fi 6 AX201'; mac = 'aa:bb:cc:00:00:02'; mask = '255.255.0.0'; gateway = ''; dhcp = 'dhcp' },
  @{ ip = '172.17.80.1'; name = 'Hyper-V Virtual Ethernet Adapter'; mac = ''; mask = ''; gateway = ''; dhcp = 'static' },
  @{ ip = '169.254.10.2'; name = 'Realtek USB'; mac = ''; mask = ''; gateway = ''; dhcp = 'dhcp' })
$other = Get-OtherAdapters $all $all[0] '10.10.20.42'
Check 'other adapters: one' $other.Count 1
Check 'other adapters: the Wi-Fi' $other[0].name 'Intel Wi-Fi 6 AX201'
Check 'other adapters: none without a main' (Get-OtherAdapters @($all[0]) $null '10.10.20.42').Count 0
# As Get-AdapterByAsset hands them over: a list of the asset's adapters, or nothing for an asset without one.
Check 'other adapters: from the adapter list' (Get-OtherAdapters $map['7'] $nic '10.10.20.42')[0].ip '192.168.56.1'
Check 'other adapters: no adapters' (Get-OtherAdapters $map['nope'] $null '10.0.0.1').Count 0
Check 'other adapters: one record' (Get-OtherAdapters $all[1] $null '').Count 1

$locs = Get-IpLocations (New-Conn (New-Table @('IPLocation','StartIP','EndIP') @(@('Bern Lager','172.21.108.1','172.21.108.254'), @('', '1.1.1.1', '1.1.1.2'))))
Check 'ip locations read' $locs.Count 1
Check 'ip location name' $locs[0].name 'Bern Lager'

# Every antivirus product of a device is kept (Windows Defender next to another one), each once.
$saveCols = $script:Cols
$script:Cols = @{ tblAntivirus = @{ displayname = 'DisplayName' } }
$av = New-Table @('AssetID','DisplayName','onAccessScanningEnabled','productUpToDate') @(
  @('7', 'Windows Defender', 'True', 'True'), @('7', 'Cortex XDR', '1', '1'), @('7', 'Cortex XDR', '1', '1'), @('8', 'Sophos', 'False', 'True'))
$h = Get-HealthByAsset (New-Conn $av)
Check 'antivirus: both products' $h['7']['av'] 'Windows Defender, scanning on, up to date; Cortex XDR, scanning on, up to date'
Check 'antivirus: one product' $h['8']['av'] 'Sophos, scanning OFF, up to date'

# Disks: a CD/DVD drive is listed as optical, a drive without a size by its letter only.
$script:Cols = @{ tblVolume = @{ driveletter = 'DriveLetter'; drivetype = 'DriveType' } }
$vol = New-Table @('AssetID','DriveLetter','Capacity','FreeSpace','DriveType') @(
  @('7', 'C:', '254721126400', '56908316672', '3'), @('7', 'D:', '', '', '5'), @('7', 'E:', '', '', '2'))
$h = Get-HealthByAsset (New-Conn $vol)
Check 'disks: optical and no size' ($h['7']['disk'] -replace '[0-9][^/;]*/[^;]* GB', 'n/n GB') 'C: n/n GB; D: optical; E:'

# Printers: each one of a device with its port and driver (the server keeps only the real ones); without the table, none.
$script:Cols = @{ tblPrinters = @{ assetid = 'AssetID'; caption = 'Caption'; portname = 'PortName'; drivername = 'DriverName' } }
$prn = New-Table @('AssetID','Caption','PortName','DriverName') @(
  @('7', 'Office printer', '10.1.1.40', 'Example PCL6'), @('7', 'Microsoft Print to PDF', 'PORTPROMPT:', ''), @('8', 'Label printer', 'USB001', 'Example Label'))
$pm = Get-PrintersByAsset (New-Conn $prn)
Check 'printers: two on a device' $pm['7'].Count 2
Check 'printers: port' $pm['7'][0]['port'] '10.1.1.40'
Check 'printers: driver' $pm['8'][0]['driver'] 'Example Label'
Check 'printers: no location column' $pm['8'][0].Contains('location') 'False'
$script:Cols = @{ tblPrinters = @{ assetid = 'AssetID'; caption = 'Caption'; portname = 'PortName'; comment = 'Comment'; sharename = 'ShareName' } }
$prc = New-Table @('AssetID','Caption','PortName','Comment','ShareName') @(,@('9', 'MFP Spedition', '10.1.1.41', 'Colour, A3', 'MFP-SPED'))
$pmc = Get-PrintersByAsset (New-Conn $prc)
Check 'printers: comment' $pmc['9'][0]['comment'] 'Colour, A3'
Check 'printers: share name' $pmc['9'][0]['shareName'] 'MFP-SPED'
$script:Cols = @{ tblPrinters = @{ assetid = 'AssetID'; caption = 'Caption'; portname = 'PortName'; drivername = 'DriverName' } }
Check 'printers: none without the table' (& { $script:Cols = @{}; function Write-PushLog { }; $null -eq (Get-PrintersByAsset (New-Conn $prn)) }) 'True'
$script:Cols = $saveCols

# A monitor that is an asset of its own is linked to its computer from Lansweeper's Relations, either way round; an
# ended relation and one between two computers are passed over, and of two open ones the newer counts.
$saveCols = $script:Cols
$script:Cols = @{ tblAssetRelations = @{ parentassetid = 'ParentAssetID'; childassetid = 'ChildAssetID'; startdate = 'StartDate'; enddate = 'EndDate' } }
$recs = @(
  [ordered]@{ ref = '501'; assetType = 'Windows'; links = @() }, [ordered]@{ ref = '502'; assetType = 'Windows'; links = @() },
  [ordered]@{ ref = '17152'; assetType = 'Monitor'; links = @() }, [ordered]@{ ref = '17153'; assetType = 'Monitor'; links = @() },
  [ordered]@{ ref = '17154'; assetType = 'Monitor'; links = @() }, [ordered]@{ ref = 'mon-X1'; assetType = 'Monitor'; links = @([ordered]@{ ref = '501'; kind = 'attached'; port = '' }) })
$rel = New-Table @('ParentAssetID','ChildAssetID','StartDate') @(
  @('501', '17152', '2026-10-05 12:49:16'), @('17153', '501', '2026-10-05 12:49:16'),
  @('17154', '501', '2026-01-02 08:00:00'), @('17154', '502', '2026-10-05 12:49:16'), @('501', '502', '2026-10-05 12:49:16'))
Check 'relations: monitors linked' (Add-MonitorRelations (New-Conn $rel) $recs) 3
Check 'relations: monitor as child' $recs[2]['links'][0].ref '501'
Check 'relations: monitor as parent' $recs[3]['links'][0].ref '501'
Check 'relations: kind' $recs[3]['links'][0].kind 'attached'
Check 'relations: the newer of two' $recs[4]['links'][0].ref '502'
Check 'relations: computers keep theirs' $recs[0]['links'].Count 0
Check 'relations: the monitor scan link stays' $recs[5]['links'][0].ref '501'
Check 'relations: none without the table' (& { $script:Cols = @{}; Add-MonitorRelations (New-Conn $rel) $recs }) 0
$script:Cols = $saveCols

# A virtual machine a host scan lists is linked to its host, by its name before the first dot and without case; a name
# two assets share, an unknown host and a guest that is its own host are passed over; a guest two hosts list keeps its link.
$saveCols = $script:Cols
$script:Cols = @{ tblHyperVGuest = @{ assetid = 'AssetID'; name = 'Name' } }
$vrecs = @(
  [ordered]@{ ref = '10'; name = 'HV-01'; links = @() }, [ordered]@{ ref = '11'; name = 'app-01.example.local'; links = @() },
  [ordered]@{ ref = '12'; name = 'DUP'; links = @() }, [ordered]@{ ref = '13'; name = 'dup'; links = @() }, [ordered]@{ ref = '14'; name = 'FILE-01'; links = @() })
$vrecs += [ordered]@{ ref = '15'; name = 'MOVING'; links = @() }
$guests = New-Table @('AssetID','Name') @(@('10', 'APP-01'), @('10', 'dup'), @('99', 'FILE-01'), @('10', 'hv-01'), @('10', 'moving'), @('11', 'MOVING'))
Check 'vm hosts: one linked' (Add-VmHostRelations (New-Conn $guests) $vrecs) 1
Check 'vm hosts: to its host' $vrecs[1]['links'][0].ref '10'
Check 'vm hosts: kind' $vrecs[1]['links'][0].kind 'hosted'
Check 'vm hosts: a shared name is passed over' $vrecs[2]['links'].Count 0
Check 'vm hosts: an unknown host is passed over' $vrecs[4]['links'].Count 0
Check 'vm hosts: the host is not its own guest' $vrecs[0]['links'].Count 0
# A guest two hosts list gets no new host, but keeps the one it has: the server is told to keep it.
Check 'vm hosts: a guest two hosts list keeps its link' $vrecs[5]['links'].Count 1
Check 'vm hosts: keep marker' $vrecs[5]['links'][0].keep $true
Check 'vm hosts: keep marker has no host' ([string]$vrecs[5]['links'][0].ref) ''
Check 'vm hosts: none without the tables' (& { $script:Cols = @{}; Add-VmHostRelations (New-Conn $guests) $vrecs }) 0
$script:Cols = $saveCols

# A device a switch sees alone on a port is plugged into it, with the port's number; a port with several devices, a
# device on two ports, a virtual machine and a second stack member's port are passed over.
Check 'port no: 1/1/22' (Get-PortNumber '1/1/22') 22
Check 'port no: Gi1/0/5' (Get-PortNumber 'GigabitEthernet1/0/5') 5
Check 'port no: Gi0/7' (Get-PortNumber 'Gi0/7') 7
Check 'port no: Cisco uplink module' ([string](Get-PortNumber 'Te1/1/1')) ''
Check 'port no: Cisco Gi uplink module' ([string](Get-PortNumber 'Gi1/1/1')) ''
Check 'port no: ProCurve module letter' ([string](Get-PortNumber 'A1')) ''
Check 'port no: Juniper from 0' (Get-PortNumber 'ge-0/0/5') 6
Check 'port no: Juniper 10G' ([string](Get-PortNumber 'xe-0/0/1')) ''
Check 'port no: H3C aggregation' ([string](Get-PortNumber 'BAGG1')) ''
Check 'port no: 22' (Get-PortNumber '22') 22
Check 'port no: Port 7' (Get-PortNumber 'Port 7') 7
Check 'port no: second stack member' ([string](Get-PortNumber '2/1/5')) ''
Check 'port no: vlan' ([string](Get-PortNumber 'Vlan1')) ''
Check 'port no: trunk' ([string](Get-PortNumber 'Trk2')) ''
Check 'port no: port channel' ([string](Get-PortNumber 'Port-channel1')) ''
$saveCols = $script:Cols
$script:Cols = @{ tblSNMPAssetMac = @{ assetid = 'AssetID'; ifindex = 'IfIndex'; assetmacaddress = 'AssetMacAddress'; indirectlyconnected = 'IndirectlyConnected' }; tblSNMPInfo = @{ assetid = 'AssetID'; ifindex = 'IfIndex'; ifname = 'ifName'; portname = 'Portname'; ifdescription = 'IfDescription'; uplink = 'Uplink' } }
$precs = @(
  [ordered]@{ ref = '50'; name = 'SW03'; mac = 'aa:00:00:00:00:50'; assetType = 'Switch'; links = @() },
  [ordered]@{ ref = '51'; name = 'PC-ALONE'; mac = '6c:70:39:10:b0:39'; assetType = 'Windows'; links = @() },
  [ordered]@{ ref = '52'; name = 'PC-SHARE'; mac = 'aa:00:00:00:00:52'; assetType = 'Windows'; links = @() },
  [ordered]@{ ref = '53'; name = 'PHONE'; mac = 'aa:00:00:00:00:53'; assetType = 'VoIP'; links = @() },
  [ordered]@{ ref = '54'; name = 'PC-TWO'; mac = 'aa:00:00:00:00:54'; assetType = 'Windows'; links = @() },
  [ordered]@{ ref = '55'; name = 'VM-1'; mac = '00:50:56:00:00:55'; assetType = 'Windows'; links = @() },
  [ordered]@{ ref = '56'; name = 'PC-STACK2'; mac = 'aa:00:00:00:00:56'; assetType = 'Windows'; links = @() },
  [ordered]@{ ref = '58'; name = 'FW-1'; mac = 'aa:00:00:00:00:58'; assetType = 'Firewall'; links = @() },
  [ordered]@{ ref = '59'; name = 'PC-UPLINKPORT'; mac = 'aa:00:00:00:00:59'; assetType = 'Windows'; links = @() },
  [ordered]@{ ref = '61'; name = 'PC-PORTNAME'; mac = 'aa:00:00:00:00:60'; assetType = 'Windows'; links = @() },
  [ordered]@{ ref = '57'; name = 'PC-NIC'; mac = ''; nics = @(@{ mac = 'aa:00:00:00:00:57' }); assetType = 'Windows'; links = @([ordered]@{ ref = '9'; kind = 'attached'; port = '' }) })
$macs = New-Table @('sw','ix','mac','indirect','ifname','portname','ifdesc','uplink') @(
  @('50', '22', '6C:70:39:10:B0:39', 'False', '1/1/22', '', '1/1/22', 'False'),
  @('50', '5', 'AA0000000052', 'False', '1/1/5', '', '', 'False'), @('50', '5', 'AA0000000053', 'False', '1/1/5', '', '', 'False'),
  @('50', '7', 'aa:00:00:00:00:54', 'False', '1/1/7', '', '', 'False'), @('50', '8', 'aa:00:00:00:00:54', 'False', '1/1/8', '', '', 'False'),
  @('50', '9', '00:50:56:00:00:55', 'False', '1/1/9', '', '', 'False'),
  @('50', '10', 'aa:00:00:00:00:56', 'False', '2/1/10', '', '', 'False'),
  @('50', '11', 'aa:00:00:00:00:57', 'False', '', '', 'Port 11', 'False'),
  @('50', '47', 'aa:00:00:00:00:58', 'False', '1/1/47', '', '', 'False'),
  @('50', '30', '6c:70:39:10:b0:39', 'True', '1/1/30', '', '', 'False'),
  @('50', '31', 'aa:00:00:00:00:59', 'False', '1/1/31', '', '', 'True'),
  @('50', '32', 'aa:00:00:00:00:60', 'False', '', 'Port 32', '', 'False'),
  @('50', '48', 'aa:00:00:00:01:01', 'False', '1/1/48', '', '', 'False'), @('50', '48', 'aa:00:00:00:01:02', 'False', '1/1/48', '', '', 'False'), @('50', '48', 'aa:00:00:00:01:03', 'False', '1/1/48', '', '', 'False'), @('50', '48', 'aa:00:00:00:00:51', 'False', '1/1/48', '', '', 'False'))
Check 'switch ports: three linked' (Add-SwitchPortRelations (New-Conn $macs) $precs) 3
Check 'switch ports: to the switch' $precs[1]['links'][0].ref '50'
Check 'switch ports: kind' $precs[1]['links'][0].kind 'connected'
Check 'switch ports: port number' $precs[1]['links'][0].port '22'
Check 'switch ports: a port with two devices is passed over' "$($precs[2]['links'].Count)/$($precs[3]['links'].Count)" '0/0'
Check 'switch ports: a device on two ports is passed over' $precs[4]['links'].Count 0
Check 'switch ports: a virtual machine is passed over' $precs[5]['links'].Count 0
Check 'switch ports: a second stack member is passed over' $precs[6]['links'].Count 0
Check 'switch ports: network gear is passed over' $precs[7]['links'].Count 0
Check 'switch ports: seen only through another switch: not a second port' $precs[1]['links'][0].port '22'
Check 'switch ports: a port Lansweeper marks as uplink is passed over' $precs[8]['links'].Count 0
Check 'switch ports: by Lansweeper''s port name' $precs[9]['links'][0].port '32'
Check 'switch ports: by an adapter, the other links stay' (($precs[10]['links'] | ForEach-Object { "$($_.kind):$($_.port)" }) -join ',') 'attached:,connected:11'
Check 'switch ports: none without the tables' (& { $script:Cols = @{}; Add-SwitchPortRelations (New-Conn $macs) $precs }) 0
$script:Cols = $saveCols

# A switch's port count from its interfaces: the highest plain port number, the fast ports at the end as SFP+; VLANs
# and other kinds are no ports.
$saveCols = $script:Cols
$script:Cols = @{ tblSNMPInfo = @{ assetid = 'AssetID'; ifname = 'ifName'; portname = 'Portname'; ifdescription = 'IfDescription'; iftype = 'IfType'; ifspeed = 'IfSpeed' } }
$crecs = @([ordered]@{ ref = '50'; name = 'SW03'; links = @() }, [ordered]@{ ref = '60'; name = 'SW-SMALL'; links = @() }, [ordered]@{ ref = '70'; name = 'SW-ALLFAST'; links = @() })
$rows = @()
for ($i = 1; $i -le 24; $i++) { $rows += , @('50', "1/1/$i", '', '', '6', '1000000000') }
for ($i = 25; $i -le 28; $i++) { $rows += , @('50', "1/1/$i", '', '', '6', '10000000000') }
$rows += , @('50', 'vlan1', '', '', '53', ''); $rows += , @('50', '1/1/99', '', '', '24', '')
$rows += , @('60', '1', '', '', '', ''); $rows += , @('60', '2', '', '', '', '')
for ($i = 1; $i -le 8; $i++) { $rows += , @('70', "$i", '', '', '6', '10000000000') }
$ifs = New-Table @('sw','ifname','portname','ifdesc','iftype','ifspeed') $rows
Check 'port counts: two switches' (Add-SwitchPortCounts (New-Conn $ifs) $crecs) 2
Check 'port counts: copper' $crecs[0]['portCount'] '24'
Check 'port counts: SFP+ at the end' $crecs[0]['sfpCount'] '4'
Check 'port counts: too few ports' ([string]$crecs[1]['portCount']) ''
Check 'port counts: all fast, no split' "$($crecs[2]['portCount'])/$($crecs[2]['sfpCount'])" '8/0'
$script:Cols = $saveCols

# What the push leaves out is counted in Lansweeper and said in the log.
$Config = @{ MaxAgeDays = 0 }
$script:Cols['tblAssetCustom'] = @{ state = 'State'; assetid = 'AssetID' }; $script:Cols['tblAssets'] = @{ lastseen = 'Lastseen' }
$left = Get-LeftOut (New-Conn (New-Table @('total','inactive','old') @(,@('120', '15', '0')))) 100
Check 'left out: inactive' $left.inactive 15
Check 'left out: no name' $left.noName 5
Check 'left out: log line' (Format-LeftOut $left) 'Lansweeper has 120 asset(s); left out: 15 not active in Lansweeper (state other than Active), 5 without a name'
Check 'left out: none' (Format-LeftOut ([ordered]@{ total = 3; inactive = 0; old = 0; noName = 0 })) 'Lansweeper has 3 asset(s); all are sent'

# The upload: IP locations go with the first batch only.
$Config = @{ NobsUrl = 'https://nobs.example.ch'; BatchSize = 2 }
$script:IpLocations = $locs
$script:Sent = @()
function Set-NobsCertificatePin {}
function Invoke-RestMethod { param($Uri, $Method, $Body, $ContentType, $Headers, $TimeoutSec) $script:Sent += [System.Text.Encoding]::UTF8.GetString($Body); return @{ counts = @{ created = 1 } } }
$recs = @(@{ name = 'A'; ref = '1' }, @{ name = 'B'; ref = '2' }, @{ name = 'C'; ref = '3' })
$tot = Send-Records $recs 'tok'
Check 'batches sent' $script:Sent.Count 2
Check 'first batch has ip locations' (($script:Sent[0] | ConvertFrom-Json).ipLocations.Count) 1
Check 'second batch has none' ($null -eq ($script:Sent[1] | ConvertFrom-Json).ipLocations) 'True'
Check 'totals' $tot.created 2
# Setup: the address as typed becomes the one NOBS needs; the settings file keeps its other lines.
Check 'url host only' (Get-NobsUrlText 'inventory.example.ch') 'https://inventory.example.ch'
Check 'url trailing slash and api' (Get-NobsUrlText 'https://inventory.example.ch/api/') 'https://inventory.example.ch'
Check 'url http kept' (Get-NobsUrlText ' http://10.0.0.5:8080 ') 'http://10.0.0.5:8080'
$bad = try { Get-NobsUrlText 'not an address' ; 'accepted' } catch { 'refused' }
Check 'url with a space refused' $bad 'refused'
$cfgFile = Join-Path ([IO.Path]::GetTempPath()) ("nobs-cfg-" + [guid]::NewGuid() + '.ps1')
Set-Content -LiteralPath $cfgFile -Value @('$Config.MaxAgeDays = 30', "`$Config.NobsUrl = 'https://old.example.ch'")
Save-LocalConfig $cfgFile @{ NobsUrl = 'https://inventory.example.ch'; NobsCertThumbprint = 'AB12'; SqlFromLansweeper = $true }
$lines = Get-Content -LiteralPath $cfgFile
Check 'config keeps other lines' ($lines -contains '$Config.MaxAgeDays = 30') 'True'
Check 'config has the new address once' (@($lines | Where-Object { $_ -match 'NobsUrl' }).Count) 1
Check 'config address' ($lines -contains "`$Config.NobsUrl = 'https://inventory.example.ch'") 'True'
Check 'config thumbprint' ($lines -contains "`$Config.NobsCertThumbprint = 'AB12'") 'True'
Check 'config switch' ($lines -contains '$Config.SqlFromLansweeper = $true') 'True'
Save-LocalConfig $cfgFile @{ NobsUrl = 'https://other.example.ch'; NobsCertThumbprint = '' }
$lines = Get-Content -LiteralPath $cfgFile
Check 'config replaced, empty left out' ((@($lines | Where-Object { $_ -match 'NobsUrl|NobsCertThumbprint' }) -join '|')) "`$Config.NobsUrl = 'https://other.example.ch'"
Check 'config keeps the switch' ($lines -contains '$Config.SqlFromLansweeper = $true') 'True'
Remove-Item -LiteralPath $cfgFile

# The token is checked with an empty push: accepted, wrong (401), or the push turned off (403).
function Set-NobsCertificatePin { }
$script:Answer = 0
function Get-HttpStatus($err) { return $script:Answer }
function Invoke-RestMethod { param($Uri, $Method, $Body, $ContentType, $Headers, $TimeoutSec) $script:Asked = $Uri; if ($script:Answer) { throw "HTTP $script:Answer" }; return @{ counts = @{} } }
$Config.NobsUrl = 'https://inventory.example.ch'
Check 'token accepted' (Test-NobsToken 'good') ''
Check 'token check uses the push' $script:Asked 'https://inventory.example.ch/api/feed/push'
$script:Answer = 401; Check 'token wrong' ((Test-NobsToken 'bad') -match 'token is wrong') 'True'
$script:Answer = 403; Check 'push turned off' ((Test-NobsToken 'x') -match 'script push') 'True'

# The check-in (Sync now in NOBS): asks with the token and the minutes between check-ins; pushes only when told to.
$CheckEvery = 2
$dir = Join-Path ([System.IO.Path]::GetTempPath()) ('nobs-push-test-' + [guid]::NewGuid()); New-Item -ItemType Directory -Path $dir | Out-Null
$Config.DataDir = $dir
function Write-PushLog($m, $l) { $script:Logged += "$m" }
function Invoke-RestMethod { param($Uri, $Method, $Body, $ContentType, $Headers, $TimeoutSec) $script:Asked = $Uri; $script:AskedBody = $Body; $script:AskedAuth = $Headers.Authorization; if ($script:Answer) { throw "HTTP $script:Answer" }; return @{ push = $script:Wanted } }
$script:Answer = 0; $script:Wanted = $true
Check 'check-in: push wanted' (Test-PushWanted 'tok') 'True'
Check 'check-in: address' $script:Asked 'https://inventory.example.ch/api/feed/check-in'
Check 'check-in: says how often' $script:AskedBody '{"every":2}'
Check 'check-in: with the token' $script:AskedAuth 'Bearer tok'
$script:Wanted = $false
Check 'check-in: nothing wanted' (Test-PushWanted 'tok') 'False'
$script:Logged = @(); $script:Answer = 404
Check 'check-in: older NOBS is no error' (Test-PushWanted 'tok') 'False'
Check 'check-in: older NOBS said once' ($script:Logged.Count) '1'
Test-PushWanted 'tok' | Out-Null
Check 'check-in: and not again the same day' ($script:Logged.Count) '1'
$script:Answer = 401
$threw = ''; try { Test-PushWanted 'bad' | Out-Null } catch { $threw = $_.Exception.Message }
Check 'check-in: wrong token stops it' ($threw -match 'SetCredential') 'True'
Remove-Item -Recurse -Force $dir

if ($fails) { Write-Host "$fails failed"; exit 1 } else { Write-Host 'all passed' }
