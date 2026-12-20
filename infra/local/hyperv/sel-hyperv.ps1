#requires -Version 5.1
<#
.SYNOPSIS
Safe local plan/preflight and optional new stopped Hyper-V Linux VM creation.
.DESCRIPTION
Plan is the default and reads only the supplied JSON. Preflight reads this
Windows host (not a remote computer); it never modifies VM/network settings.
Provision requires -Execute and one high-impact ShouldProcess confirmation.
Existing VMs, switches, disk paths, firewall, DHCP, secrets and workloads are
never changed. New VM remains off. Run only on the approved SEL console.
#>
[CmdletBinding(SupportsShouldProcess=$true, ConfirmImpact='High')]
param(
    [Parameter(Mandatory=$true)]
    [string] $PlanPath,
    [ValidateSet('Plan', 'Preflight', 'Provision')]
    [string] $Action = 'Plan',
    [switch] $Execute
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-Field {
    param([bool] $Condition, [string] $Field, [string] $Reason)
    if (-not $Condition) { throw "Invalid Hyper-V plan: ${Field}: $Reason" }
}

function Assert-WindowsPath {
    param([object] $Value, [string] $Field)
    Assert-Field ($Value -is [string] -and $Value -notmatch '[\r\n]' -and $Value.Length -le 240 -and
        $Value -match '^[A-Za-z]:\\[A-Za-z0-9 _().-]+(?:\\[A-Za-z0-9 _().-]+)*$') $Field 'explicit absolute local-drive Windows path required'
    foreach ($segment in $Value.Substring(3).Split([char]92)) {
        Assert-Field (-not $segment.EndsWith('.') -and -not $segment.EndsWith(' ') -and
            $segment -notmatch '^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)') $Field 'reserved or ambiguous path segment'
    }
}

function Assert-Integer {
    param([object] $Value, [string] $Field, [int] $Min, [int] $Max)
    $numeric = ($Value -is [int] -or $Value -is [long] -or $Value -is [double] -or $Value -is [decimal])
    Assert-Field ($numeric -and $Value -ge $Min -and $Value -le $Max -and
        [Math]::Floor([double]$Value) -eq [double]$Value) $Field "integer required in [$Min, $Max]"
}

function Read-LocalPlan {
    param([string] $LiteralPath)
    try {
        $raw = Get-Content -Raw -LiteralPath $LiteralPath
        if (-not $raw.TrimStart().StartsWith('{')) { throw 'JSON object required.' }
        $plan = $raw | ConvertFrom-Json
    }
    catch { throw 'Could not read or parse local Hyper-V plan.' }
    Assert-Field ($null -ne $plan -and $plan -is [pscustomobject]) 'document' 'object required'
    $fields = @(
        'formatVersion', 'vmName', 'switchName', 'switchType', 'vmRoot', 'isoPath', 'isoSha256',
        'vcpus', 'memoryMinGiB', 'memoryStartGiB', 'memoryMaxGiB', 'diskGiB',
        'hostReserveMemoryGiB', 'hostReserveDiskGiB'
    )
    $names = @($plan.PSObject.Properties.Name)
    $same = $names.Count -eq $fields.Count
    foreach ($field in $fields) { if ($names -cnotcontains $field) { $same = $false } }
    Assert-Field $same 'document' 'missing or extra properties; no secrets or arbitrary commands permitted'
    Assert-Integer $plan.formatVersion 'formatVersion' 1 1
    Assert-Field ($plan.vmName -is [string] -and $plan.vmName -notmatch '[\r\n]' -and $plan.vmName -match '^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$' -and
        $plan.vmName -notmatch '^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$') 'vmName' 'explicit wildcard-free safe VM name required'
    Assert-Field ($plan.switchName -is [string] -and $plan.switchName -notmatch '[\r\n]' -and $plan.switchName -match '^[A-Za-z0-9][A-Za-z0-9 _().-]{0,79}$' -and
        -not $plan.switchName.EndsWith(' ')) 'switchName' 'explicit existing switch name required'
    Assert-Field ($plan.switchType -is [string] -and @('External', 'Internal') -ccontains $plan.switchType) 'switchType' 'External or Internal existing approved routed switch required'
    Assert-WindowsPath $plan.vmRoot 'vmRoot'
    Assert-WindowsPath $plan.isoPath 'isoPath'
    Assert-Field ($plan.isoPath -match '\.iso$') 'isoPath' 'Linux installation ISO required'
    Assert-Field ($plan.isoSha256 -is [string] -and $plan.isoSha256.Length -eq 64 -and $plan.isoSha256 -match '^[a-fA-F0-9]{64}$' -and
        $plan.isoSha256 -notmatch '^0{64}$') 'isoSha256' 'independently verified actual SHA-256 required'
    Assert-Integer $plan.vcpus 'vcpus' 2 32
    Assert-Integer $plan.memoryMinGiB 'memoryMinGiB' 4 128
    Assert-Integer $plan.memoryStartGiB 'memoryStartGiB' 4 128
    Assert-Integer $plan.memoryMaxGiB 'memoryMaxGiB' 4 128
    Assert-Integer $plan.diskGiB 'diskGiB' 64 2048
    Assert-Integer $plan.hostReserveMemoryGiB 'hostReserveMemoryGiB' 4 256
    Assert-Integer $plan.hostReserveDiskGiB 'hostReserveDiskGiB' 8 1024
    Assert-Field ($plan.memoryMinGiB -le $plan.memoryStartGiB -and $plan.memoryStartGiB -le $plan.memoryMaxGiB) 'memory' 'require minimum <= startup <= maximum'
    $vmDir = "$($plan.vmRoot)\$($plan.vmName)"
    $vhd = "$vmDir\$($plan.vmName).vhdx"
    Assert-Field ($vhd.Length -le 240) 'vmRoot' 'new VM/VHDX path too long'
    Assert-Field (-not $plan.isoPath.StartsWith("$vmDir\", [StringComparison]::OrdinalIgnoreCase) -and
        $plan.isoPath -ine $vmDir) 'isoPath' 'installer cannot be inside the not-yet-created VM directory'
    return $plan
}

function Show-SafePlan {
    param([object] $Plan, [string] $Result)
    [ordered]@{
        result = $Result
        generation = 2
        switchType = $Plan.switchType
        vcpus = $Plan.vcpus
        dynamicMemoryGiB = @($Plan.memoryMinGiB, $Plan.memoryStartGiB, $Plan.memoryMaxGiB)
        maxVirtualDiskGiB = $Plan.diskGiB
        hostReserveGiB = @{ memory = $Plan.hostReserveMemoryGiB; disk = $Plan.hostReserveDiskGiB }
        operations = @('create a new VM directory and dynamic VHDX', 'register a new stopped VM',
            'configure CPU, memory, UEFI signed-Linux Secure Boot and selected ISO')
        excluded = @('start a VM', 'modify switches, DHCP, firewall or existing VMs',
            'access credentials', 'install a guest or deploy Lum', 'import case data', 'contact a remote host')
    } | ConvertTo-Json -Depth 5
}

function Assert-NoReparsePoint {
    param([string] $LiteralPath)
    $item = Get-Item -LiteralPath $LiteralPath -Force
    while ($null -ne $item) {
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw 'Storage and ISO paths must not traverse symlinks or junctions.'
        }
        if ($item -is [IO.FileInfo]) { $item = $item.Directory }
        else { $item = $item.Parent }
    }
}

function Get-FixedLocalDisk {
    param([string] $Path)
    $letter = $Path.Substring(0, 2)
    $drive = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='$letter'"
    if ($null -eq $drive -or $drive.DriveType -ne 3) {
        throw 'Storage and ISO must be on explicit local fixed disks.'
    }
    return $drive
}

function Assert-HostPreflight {
    param([object] $Plan)
    if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
        throw 'Host checks require an authorized Windows Hyper-V console.'
    }
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run host checks in an explicitly authorized elevated Windows PowerShell console.'
    }
    Import-Module Hyper-V -ErrorAction Stop
    $required = @{
        'Get-VMHost' = @()
        'Get-VM' = @('Id')
        'Get-VMSwitch' = @()
        'New-VHD' = @('Dynamic', 'Path', 'SizeBytes')
        'New-VM' = @('Generation', 'VHDPath', 'SwitchName', 'Path', 'MemoryStartupBytes')
        'Set-VM' = @('VM', 'AutomaticCheckpointsEnabled', 'CheckpointType', 'AutomaticStartAction', 'AutomaticStopAction')
        'Set-VMProcessor' = @('VM', 'Count')
        'Set-VMMemory' = @('VM', 'MinimumBytes', 'StartupBytes', 'MaximumBytes', 'DynamicMemoryEnabled')
        'Get-VMDvdDrive' = @('VM')
        'Add-VMDvdDrive' = @('VM', 'Path', 'Passthru')
        'Set-VMDvdDrive' = @('VMDvdDrive', 'Path', 'Passthru')
        'Set-VMFirmware' = @('VM', 'EnableSecureBoot', 'SecureBootTemplate', 'FirstBootDevice')
        'Get-VHD' = @('Path')
        'Get-VMNetworkAdapter' = @('VM')
    }
    foreach ($name in $required.Keys) {
        $command = Get-Command -Name $name -Module Hyper-V -ErrorAction Stop
        foreach ($parameter in $required[$name]) {
            if (-not $command.Parameters.ContainsKey($parameter)) { throw 'Installed Hyper-V cmdlet contract does not match this provisioning plan.' }
        }
    }
    $null = Get-VMHost
    $switches = @(Get-VMSwitch | Where-Object { $_.Name -ceq $Plan.switchName })
    if ($switches.Count -ne 1 -or $switches[0].SwitchType.ToString() -cne $Plan.switchType) {
        throw 'The explicitly selected existing switch was not found or has a different type. No switch will be created or modified.'
    }
    if (@(Get-VM | Where-Object { $_.Name -ieq $Plan.vmName }).Count -ne 0) {
        throw 'VM name already exists; this script never reconfigures or deletes an existing VM.'
    }
    if (-not (Test-Path -LiteralPath $Plan.vmRoot -PathType Container)) {
        throw 'Owner-selected VM root directory must exist before preflight.'
    }
    $vmDir = "$($Plan.vmRoot)\$($Plan.vmName)"
    if (Test-Path -LiteralPath $vmDir) {
        throw 'VM target path already exists; no files will be overwritten.'
    }
    if (-not (Test-Path -LiteralPath $Plan.isoPath -PathType Leaf)) {
        throw 'Owner-selected verified Linux ISO must exist before preflight.'
    }
    Assert-NoReparsePoint $Plan.vmRoot
    Assert-NoReparsePoint $Plan.isoPath
    $disk = Get-FixedLocalDisk $Plan.vmRoot
    $null = Get-FixedLocalDisk $Plan.isoPath
    if ($disk.FileSystem -notin @('NTFS', 'ReFS')) {
        throw 'VM/VHDX storage requires a local NTFS or ReFS volume.'
    }
    if ([double]$disk.FreeSpace -lt (([long]$Plan.diskGiB + [long]$Plan.hostReserveDiskGiB) * 1GB)) {
        throw 'Insufficient free disk capacity for full VHDX growth plus configured host reserve.'
    }
    $os = Get-CimInstance -ClassName Win32_OperatingSystem
    $machine = Get-CimInstance -ClassName Win32_ComputerSystem
    if ([long]$machine.NumberOfLogicalProcessors -le [long]$Plan.vcpus) {
        throw 'Host CPU capacity check failed: reserve at least one logical core.'
    }
    if ([double]$os.FreePhysicalMemory * 1KB -lt (([long]$Plan.memoryStartGiB + [long]$Plan.hostReserveMemoryGiB) * 1GB)) {
        throw 'Insufficient currently free memory for startup plus configured host reserve.'
    }
    if ([double]$os.TotalVisibleMemorySize * 1KB -lt (([long]$Plan.memoryMaxGiB + [long]$Plan.hostReserveMemoryGiB) * 1GB)) {
        throw 'Configured VM growth plus host reserve exceeds visible physical memory.'
    }
    $hash = (Get-FileHash -LiteralPath $Plan.isoPath -Algorithm SHA256).Hash
    if ($hash -ine $Plan.isoSha256) {
        throw 'Installer SHA-256 does not match the independently verified checksum.'
    }
}

if ($Action -eq 'Provision' -and -not $Execute) {
    throw 'Provision requires explicit -Execute and ShouldProcess approval; no host checks or mutations were run.'
}
if ($Action -ne 'Provision' -and $Execute) {
    throw '-Execute is allowed only with -Action Provision.'
}

$plan = Read-LocalPlan $PlanPath
if ($Action -eq 'Plan') {
    Show-SafePlan $plan 'plan-only; host checks have not run'
    return
}

Assert-HostPreflight $plan
if ($Action -eq 'Preflight') {
    Show-SafePlan $plan 'local preflight passed; no infrastructure changed'
    return
}

if (-not $PSCmdlet.ShouldProcess('new stopped Gen2 VM and new VHDX only', 'Provision approved SEL test VM')) {
    Show-SafePlan $plan 'provision not authorized; no infrastructure changed'
    return
}

# Re-check all host gates after confirmation to avoid acting on a stale plan.
Assert-HostPreflight $plan
$vmDir = "$($plan.vmRoot)\$($plan.vmName)"
$vhdPath = "$vmDir\$($plan.vmName).vhdx"

try {
    # Never use Force; never roll back by deleting files. Any partial allocation
    # remains stopped and is subject to manual owner review.
    $null = New-Item -ItemType Directory -Path $vmDir -Confirm:$false
    $null = New-VHD -Path $vhdPath -SizeBytes ([long]$plan.diskGiB * 1GB) -Dynamic -Confirm:$false
    $vm = New-VM -Name $plan.vmName -Path $vmDir -VHDPath $vhdPath -Generation 2 `
        -MemoryStartupBytes ([long]$plan.memoryStartGiB * 1GB) -SwitchName $plan.switchName -Confirm:$false
    $null = Set-VMProcessor -VM $vm -Count ([int]$plan.vcpus) -Confirm:$false
    $null = Set-VMMemory -VM $vm -DynamicMemoryEnabled $true -MinimumBytes ([long]$plan.memoryMinGiB * 1GB) `
        -StartupBytes ([long]$plan.memoryStartGiB * 1GB) -MaximumBytes ([long]$plan.memoryMaxGiB * 1GB) -Confirm:$false
    $null = Set-VM -VM $vm -AutomaticStartAction Nothing -AutomaticStopAction ShutDown `
        -AutomaticCheckpointsEnabled $false -CheckpointType ProductionOnly -Confirm:$false
    $dvds = @(Get-VMDvdDrive -VM $vm)
    if ($dvds.Count -eq 0) {
        $dvd = Add-VMDvdDrive -VM $vm -Path $plan.isoPath -Passthru -Confirm:$false
    } elseif ($dvds.Count -eq 1) {
        $dvd = Set-VMDvdDrive -VMDvdDrive $dvds[0] -Path $plan.isoPath -Passthru -Confirm:$false
    } else {
        throw 'New VM has unexpected DVD topology.'
    }
    $null = Set-VMFirmware -VM $vm -EnableSecureBoot On -SecureBootTemplate MicrosoftUEFICertificateAuthority `
        -FirstBootDevice $dvd -Confirm:$false
    $actual = Get-VM -Id $vm.Id
    $vhd = Get-VHD -Path $vhdPath
    $adapters = @(Get-VMNetworkAdapter -VM $actual)
    if ($actual.Generation -ne 2 -or $actual.State.ToString() -ne 'Off' -or
        $vhd.VhdType.ToString() -ne 'Dynamic' -or $adapters.Count -ne 1 -or
        $adapters[0].SwitchName -cne $plan.switchName) {
        throw 'Post-provision VM topology verification failed.'
    }
} catch {
    # Don't remove a VM or VHDX on failure, and don't log raw host errors.
    throw 'Provisioning did not finish. Inspect the new stopped VM/storage locally; partial artifacts were intentionally not deleted. Re-running refuses collisions.'
}

Show-SafePlan $plan 'new stopped VM created and basic topology verified; install Linux manually after owner review'
