# SEL Hyper-V deployment handoff (optional fallback)

This path is not a prerequisite for the [preferred cloud-first Earth deployment](HOSTED-CLOUD.md). Do not provision or access SEL solely to make the cloud database available.

The Lūm runtime is Linux containers **inside an isolated Hyper-V Linux VM**. This optional tooling prepares a **new, stopped** VM on the owner's existing Windows Hyper-V host. It does not configure or migrate any running Windows service, existing VM, virtual switch, firewall, DHCP/DNS, remote management, or credentials. It does not install the Linux guest, deploy the stack, or import case data. The actual owner-selected infrastructure is intentionally absent from the repository and from shared agent context.

## 1. Owner inputs and plan-only validation

Copy [plan.example.json](../infra/local/hyperv/plan.example.json) to a private local file **outside every repository**, substitute actual values from the authorized SEL console, and keep it there. No secret fields are supported. It deliberately contains an invalid ISO-checksum sentinel and cannot be provisioned unedited.

- Exact *new* VM name and existing approved switch name/type. External or Internal are supported, but an Internal switch must already have the owner's approved private routing/VPN. The script will not create routing or change a switch. Do not select a switch just because it is first in an inventory. If no approved network exists, stop.
- Owner-selected existing local VM storage folder on a fixed NTFS/ReFS disk, and separately downloaded, officially supported signed Linux installer ISO outside the target VM folder. Independently verify its published SHA-256 from the distro's authenticated release channels before recording the checksum; merely hashing an unverified download is not source verification.
- CPU, dynamic-memory min/start/max, VHDX capacity, and physical-host memory/disk reserves. The sample values are initial test sizing, not a measured capacity recommendation. Disk preflight requires free space for full dynamic growth plus reserve. Host CPU, current free memory and maximum physical memory are checked.

Validate the copied JSON on any workstation with Node 24, **without probing the network or evaluating Hyper-V state**:

```bash
node infra/local/hyperv/hyperv-plan.mjs /path/outside/repositories/owner-plan.json
node --test infra/local/hyperv/hyperv-plan.test.mjs
```

On Windows PowerShell 5.1+ the native planning mode also uses only the supplied JSON. It emits redacted resource/capability information, not names, paths, or hashes:

```powershell
$Plan = 'C:\private-local\owner-plan.json' # Replace privately with your actual path.
.\infra\local\hyperv\test-sel-hyperv.ps1
.\infra\local\hyperv\sel-hyperv.ps1 -PlanPath $Plan
```

Read the reviewed script and adhere to the host's script-signing/execution policy. Do not disable the system policy, ask an agent to type credentials, or upload the real plan. The native test checks the PowerShell parser, plan-only behavior, malformed/unknown field rejection and forbidden mutation commands on synthetic data; it does not need the Hyper-V module or elevated access. A portable validation pass alone is not certification of the Windows script, hardware, switch or installed Hyper-V version.

## 2. Read-only preflight on the approved SEL console

Run the following on the actual owner-approved **local/elevated Windows PowerShell console**, not in cloud Codex or a remote-shell guessing workflow:

```powershell
.\infra\local\hyperv\sel-hyperv.ps1 -PlanPath $Plan -Action Preflight
```

This checks administrator access, locally installed Hyper-V cmdlet/parameter contracts, exact existing switch and expected switch type, absent target VM/path, existing storage and ISO paths without reparse/junction redirection, fixed local disk/NTFS or ReFS, compute/disk reserves and actual ISO SHA-256. It makes no infrastructure changes, inspects the local VM/switch inventory only inside the operator process, and does not print other VM names or the host's network addresses.

Do **not** solve a failed preflight by weakening safety checks, disabling Secure Boot, enabling Hyper-V, moving existing services, deleting files, choosing a random switch, using WAN forwarding, or changing the host's network. Resolve the specific failure with the owner. If Hyper-V is not actually enabled or available on SEL, install/enable its prerequisites only in a separately authorized maintenance action. Preflight cannot prove a selected network is appropriately private or safely routed; that still requires owner verification. Real host inventory and capacity are not captured in cloud agent context.

## 3. Optional explicit provisioning

Review the plan with the owner. The provisioning path requires both `-Action Provision -Execute` and PowerShell's high-impact confirmation. To exercise the actuation guard on a host that passes preflight without changing it:

```powershell
.\infra\local\hyperv\sel-hyperv.ps1 -PlanPath $Plan -Action Provision -Execute -WhatIf
```

Only after approval:

```powershell
.\infra\local\hyperv\sel-hyperv.ps1 -PlanPath $Plan -Action Provision -Execute -Confirm
```

The script repeats preflight after confirmation, creates a new VM directory and dynamic VHDX, registers a generation-2 VM on the *existing* selected switch, configures dynamic memory/CPU, disables automatic checkpoints and autostart, and attaches the signed Linux installer with the Linux-compatible Microsoft UEFI CA Secure Boot template. It verifies generation, stopped state, dynamic VHD type and NIC/switch topology. There is no VM start or mutation of a pre-existing VM. Passing a real plan without explicit execute is dry-run or fails before host checks.

If provisioning is interrupted or partially fails, the script deliberately does **not** delete or overwrite the new VM/files. Review these locally; a subsequent invocation refuses a VM name or target directory collision. The owner may clean up only the reviewed new artifacts using normal Hyper-V administration. Do not run this against the live authoritative database stack, and never use `Remove-VM`, `down -v`, or a reset as recovery automation.

## 4. Owner VM installation and local route

Once the new stopped VM is inspected and approved, use normal Hyper-V Manager/VMConnect to boot the trusted ISO and install the maintained Linux distribution. Choose encrypted guest storage from the beginning, install current security updates and only required services. Verify actual Hyper-V guest integration, CPU/memory, signed boot, storage, and the approved private network. Do not run this installer unattended with plaintext passwords or copy any real evidence into it. If the selected distribution's signed boot configuration differs, investigate the supported UEFI template before altering anything.

After installation, remove installer media and verify normal disk boot locally. Configure an owner-managed DHCP reservation or approved static private address based on the actual assigned NIC and existing DHCP network; do not make up a MAC, IP or network range. Choose two stable DNS names and a trusted certificate covering the identity and application origins. Obtain a local authorized SSH route only after verifying the host key out-of-band; follow [the existing SSH/Vaultwarden guidance](LOCAL-STACK.md). No agent-forwarding, password/SSH key disclosure, or public reverse tunnel.

## 5. Complete local Lūm deployment

Follow [LOCAL-STACK.md](LOCAL-STACK.md) on the installed guest. Local operator obtains scoped development-vault credentials and TLS material in a private interactive session. Prepare the runtime, run base Compose config/smoke checks, provision named/recovery Keycloak users and platform passkeys, initialize DB schema and synthetic project grants, then activate the hosted profile. None of those owner operations can be inferred or executed from this plan. Keep the Lūm checkout public/code-only, case repositories private and separate, original exhibits separately protected, and credentials out of model context.

**Before real case import:** record actual image versions/digests, private port exposure and HTTPS trust, backup and isolated restore, authorized and revoked user/service-account access, device-native Touch ID and phone passkey behavior, API revision/validator/integrity results on synthetic data, and an approved dry-run of case synchronization. Synced case data remains private, and exportable interchangeable repository snapshots cannot silently override the central DB revision. Nothing in this handoff authorizes a confidential import or claims a working historical dataset.

## Evidence and remaining gates

Portable Node validation and synthetic test cases can run independently of Hyper-V. Windows PowerShell parser/synthetic tests must be run in the actual supported PowerShell runtime; host preflight and provisioning require the owner-approved SEL console. Preflight is not a network route certificate; provisioning is not guest installation or database certification.

References reviewed against current Microsoft Hyper-V documentation: [new VM](https://learn.microsoft.com/powershell/module/hyper-v/new-vm), [dynamic memory](https://learn.microsoft.com/powershell/module/hyper-v/set-vmmemory), [VM policies](https://learn.microsoft.com/powershell/module/hyper-v/set-vm), [DVD](https://learn.microsoft.com/powershell/module/hyper-v/set-vmdvddrive), [firmware](https://learn.microsoft.com/powershell/module/hyper-v/set-vmfirmware), and [signed Linux installation on Hyper-V](https://learn.microsoft.com/en-us/troubleshoot/windows-server/virtualization/linux-virtual-machine-issue-hyper-v). The script checks cmdlet parameter presence on the target because SEL's Windows/Hyper-V baseline has not been inspected.
