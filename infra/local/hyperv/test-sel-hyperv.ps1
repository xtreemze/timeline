#requires -Version 5.1
# Uses synthetic plans only. Does not import Hyper-V or execute host preflight.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$script = Join-Path $PSScriptRoot 'sel-hyperv.ps1'
$example = Join-Path $PSScriptRoot 'plan.example.json'

$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($script, [ref]$tokens, [ref]$errors)
if (@($errors).Count -ne 0) { throw 'Hyper-V script has PowerShell parse errors.' }

$forbidden = @('Start-VM', 'Remove-VM', 'Remove-VHD', 'New-VMSwitch', 'Remove-VMSwitch',
    'Set-VMSwitch', 'Connect-VMNetworkAdapter', 'Add-VMNetworkAdapter', 'New-NetNat',
    'New-NetFirewallRule', 'Set-NetFirewallRule', 'Remove-Item', 'Enable-WindowsOptionalFeature',
    'Install-WindowsFeature', 'Invoke-WebRequest', 'Invoke-Command', 'Enter-PSSession')
$commands = $ast.FindAll({param($n) $n -is [System.Management.Automation.Language.CommandAst]}, $true)
foreach ($command in $commands) {
    if ($forbidden -contains $command.GetCommandName()) { throw 'Forbidden infrastructure mutation or remote action in script.' }
}

$dir = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString())
$null = New-Item -ItemType Directory -Path $dir
try {
    $fixture = Join-Path $dir 'plan.json'
    $plan = Get-Content -Raw -LiteralPath $example | ConvertFrom-Json

    function Expect-PlanFailure {
        param([string] $File, [string] $Action = 'Plan')
        $failed = $false
        try { $null = & $script -PlanPath $File -Action $Action }
        catch { $failed = $true }
        if (-not $failed) { throw 'Unsafe plan unexpectedly accepted.' }
    }

    $plan | ConvertTo-Json | Set-Content -LiteralPath $fixture
    Expect-PlanFailure $fixture
    $plan.isoSha256 = 'abcdef01' * 8
    $plan | ConvertTo-Json | Set-Content -LiteralPath $fixture
    $output = & $script -PlanPath $fixture | Out-String
    $report = $output | ConvertFrom-Json
    if ($report.result -ne 'plan-only; host checks have not run' -or
        $output.Contains($plan.vmName) -or $output.Contains($plan.switchName) -or
        $output.Contains($plan.isoSha256) -or $output.Contains('HyperV')) {
        throw 'Plan output not redacted or did not remain plan-only.'
    }
    Expect-PlanFailure $fixture -Action Provision
    $plan.switchName = '*'
    $plan | ConvertTo-Json | Set-Content -LiteralPath $fixture
    Expect-PlanFailure $fixture
    $plan.switchName = 'Synthetic existing switch'
    $plan.vmRoot = 'D:\VMs\..\Windows'
    $plan | ConvertTo-Json | Set-Content -LiteralPath $fixture
    Expect-PlanFailure $fixture
    $plan.vmRoot = 'D:\VMs'
    $plan.memoryMinGiB = 12
    $plan.memoryStartGiB = 8
    $plan | ConvertTo-Json | Set-Content -LiteralPath $fixture
    Expect-PlanFailure $fixture
    $plan.memoryMinGiB = 4
    $plan | Add-Member -NotePropertyName 'arbitrarySecret' -NotePropertyValue 'test-only marker'
    $plan | ConvertTo-Json | Set-Content -LiteralPath $fixture
    Expect-PlanFailure $fixture
    Write-Output 'PowerShell parser, mutation boundary and synthetic plan/denial checks passed.'
} finally {
    # Delete only this test's newly allocated synthetic temporary directory.
    Remove-Item -LiteralPath $dir -Recurse -Force
}
