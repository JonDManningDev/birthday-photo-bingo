# Trusted party link for the network trial

Use this procedure for [#83](https://github.com/JonDManningDev/birthday-photo-bingo/issues/83) with the [standalone launcher](../../scripts/network-prototype/README.md). Run PowerShell from the primary checkout. Keep the same hostname, port and printout through Phase 2.

## Before publishing

1. Confirm permission to publish the random hostname and private LAN IPv4. Check deployed authentication and edge cookie **names and domain scope only** with the owner. Stop if a sensitive cookie reaches the trial subdomain. Repeat if deployment changes.
2. Select the active physical Wi-Fi or Ethernet adapter. Compare `Get-NetIPConfiguration` with the adapter and private IPv4 address shown for confirmation on the dashboard. Reserve port 443 for the trial if it binds. Choose 24443 before printing if necessary.
3. Keep `.local/network-prototype` private to the Windows user. Verify its ACL with `Get-Acl`, including inherited rights on child files, and confirm Git ignores it. Follow the launcher settings format. For a new trial use an unused random label such as `[guid]::NewGuid().ToString('N')` under `play.thecrowdedtable.app`.
4. Check the proposed name and its `_acme-challenge` child in the zone and at both authoritative servers. Stop on a collision, alias or unexpected delegation. Check [CAA](https://letsencrypt.org/docs/caa/) for the name and ancestors through `app`. Resolve lookup errors or any restriction on Let's Encrypt DNS-01 with the owner before issuance. Leave existing records untouched.

## Publish and compare

In Cloudflare's `thecrowdedtable.app` zone, add a single A record named `<label>.play` for the selected private IPv4. Choose **DNS only** and [TTL 1 minute](https://developers.cloudflare.com/dns/manage-dns-records/reference/ttl/). Before activation check availability against the authorities. Query the public and default resolvers after activation to avoid caching NXDOMAIN before publication.

```powershell
$trial = (Resolve-Path .local/network-prototype).Path
$settings = Get-Content "$trial\settings.env" -Raw | ConvertFrom-StringData
$name = $settings.HOSTNAME
$port = if ($settings.PORT) { [int]$settings.PORT } else { 443 }
$servers = (Resolve-DnsName thecrowdedtable.app -Type NS -DnsOnly).NameHost
foreach ($server in $servers) {
    Resolve-DnsName $name -Type A -DnsOnly -Server $server
}
Invoke-RestMethod "https://dns.google/resolve?name=$name&type=A" | Select-Object Status,Answer
Resolve-DnsName $name -Type A -DnsOnly
```

Expect the selected address from all three paths and 60 seconds on the authoritative record. Recursive TTLs can count down. An earlier NXDOMAIN can outlast the new A record TTL. Inspect the SOA TTL in the negative response with `nslookup -debug -type=A "$name."` and retry after expiry. If public DNS works but local answers stay empty or rewritten, record possible filtering and try another compatible network with the owner's approval. Do not disable rebinding protections.

## Issue for the exact name

Use [win-acme v2.4.1 x64](https://github.com/win-acme/win-acme/releases/tag/v2.4.1) under `$trial\issuance\wacs`. Check the archive digest against the official release and verify the executable signature before running. Copy `settings_default.json` to `settings.json` beside the executable. Set `Client.ConfigurationPath` and `Client.LogPath` to absolute private paths under `issuance` and disable `Validation.AllowDnsSubstitution`. Create separate staging and production export folders. Check the subscriber agreement in each directory's `meta.termsOfService` and obtain acceptance before using `--accepttos`.

Use explicit endpoints because the bundled default selects a different CA. Start with staging. Use these [manual DNS-01](https://simple-acme.com/reference/plugins/validation/manual) and [PEM export](https://simple-acme.com/reference/plugins/store/pemfiles) options.

```powershell
$work = "$trial\issuance"
$staging = 'https://acme-staging-v02.api.letsencrypt.org/'
$production = 'https://acme-v02.api.letsencrypt.org/'
$options = @('--source','manual','--host',$name,'--validationmode','dns-01',
    '--validation','manual','--store','pemfiles','--pemfilesname','party',
    '--installation','none','--notaskscheduler','--accepttos')
& "$work\wacs\wacs.exe" @options --baseuri $staging --pemfilespath "$work\staging"
```

1. Choose **Create a DNS record** by label. Its option number changed between runs. Add just the displayed TXT value at `_acme-challenge.<label>.play`. Verify the exact value using `Resolve-DnsName "_acme-challenge.$name" -Type TXT -DnsOnly -Server $server` for each authority and check a public resolver before continuing. Keep challenge values out of evidence.
2. After validation, remove just that temporary value and verify its absence. Also clean up on failure. Stop on validation or export failure. Never install a staging root or serve staging PEMs to guests.
3. Only after staging succeeds, repeat with `--baseuri $production --pemfilespath "$work\production"`. Complete the new challenge and cleanup independently. Keep ACME account data, logs and keys private. No zone token, Windows certificate installation, scheduled task or automatic renewal is required.
4. With hosting stopped, copy the production `party-chain.pem` (leaf then intermediates) and `party-key.pem` into `$trial` as `chain.pem` and `key.pem`. Verify file access remains limited to the host user. Recheck expiration before each rehearsal.

## Prove a fresh guest connection

Run the [automated checks](../../scripts/network-prototype/README.md) first. Launch with `npm run prototype:network`, confirm the selected listener and DNS result, then print the invitation. Compare the decoded QR with the exact HTTPS origin including any nondefault port. Scan from a fresh phone browser on party Wi-Fi with ordinary trust. Match the current six-character code on both screens, observe guest connectivity and confirm the connection terminates at the selected LAN address. During the exchange enter the dashboard's confirmed private address for this network and inspect the connection. Exclude other clients during this check.

```powershell
$address = Read-Host 'Confirmed private IPv4 address on the dashboard'
Get-NetTCPConnection -State Established -LocalAddress $address -LocalPort $port | Select-Object LocalAddress,LocalPort,State
```

On a certificate warning, stop and check the hostname, dates and intermediate chain. On a timeout after DNS succeeds, check listener binding, guest isolation and firewall permissions separately. Do not bypass warnings, change trust, forward ports, use HTTP or relay the trial publicly. Record device outcomes separately using the [Phase 1 matrix](../research/network-prototype-phase-1.md). A host browser alone cannot prove phone reachability.

Use **Stop trial** and verify the listeners and disposable media are gone. Retain protected settings, certificate material and invitation for Phase 2. When the address is no longer needed, remove only this trial A record and verify its absence on both authorities and after cache expiry. Keep the hostname reserved for this trial.

## Evidence from December 14, 2026

- The owner confirmed no deployed parent web app or shared authentication or edge cookies and accepted subscriber agreement v1.8. Both ACME directories advertised v1.8. Public DNS returned no A or AAAA at the apex and NXDOMAIN for `www`. No cookie values were collected.
- The physical Wi-Fi interface was active with a private IPv4 and a gateway. Neither candidate port had a listening socket. The production launcher later bound TCP 443 on that adapter.
- Both Cloudflare authorities returned NXDOMAIN for the random candidate A and challenge TXT. Google Public DNS returned NXDOMAIN for the candidate A and AAAA, and the default resolver returned NXDOMAIN for A. Public CAA checks found no restriction at the candidate, `play`, apex or `app`.
- The private settings directory has one inheritable user grant and no inherited grants. The official x64 archive matched its release SHA-256, Authenticode was valid and the client ran as a limited user. It reported a Windows event logger error on both runs but completed each order with exit code zero.
- The zone had three existing mail records. The mail names had no web addresses. The owner approved a DNS-only A record at the new name and two temporary DNS-01 challenges. After publication both authorities and Google returned only the selected private IPv4 with TTL 60. The A record remains for the next trial. The original three records are unchanged.
- Staging then production each returned a valid authorization. For each challenge both authorities and Google returned the expected single TXT value before validation and no TXT after cleanup. Both PEM exports had the exact single DNS name, matching private key and verified chain signatures. Only the production pair was copied to the launcher under the user-only ACL. The Let's Encrypt YR2 leaf expires March 14, 2027 at 19:23:21 UTC.
- The print-layout QR decoded to the exact HTTPS origin and was retained as `party-qr.png` in the private trial folder. A separate host-side request to `/api/connect` supplied the selected LAN address directly, retained the hostname and normal Node TLS checks, negotiated TLS 1.3, and received HTTP 200 with the dashboard's current run code. This isolated TLS and routing from DNS.
- Fresh desktop Chrome using default DNS failed before TLS with `ERR_NAME_NOT_RESOLVED`. Windows reported NXDOMAIN and Node lookup returned `ENOTFOUND`. Direct queries to the Wi-Fi IPv4 resolver timed out. All three IPv6 resolvers returned NXDOMAIN. At 14:23 Guatemala time one response still had 906 seconds on the negative SOA, consistent with cached pre-publication NXDOMAIN.
- At 14:39 Guatemala time, Windows and Node resolved the default lookup to the selected Wi-Fi address. The A response had 37 seconds remaining. Resolution recovered without changing DNS, trust settings or network protections.
- On the host computer, the retained QR and the new print-layout QR decoded to the same HTTPS origin. Fresh headless Chrome 158.0.8127.109 used default DNS and normal certificate checks. The guest page and `/api/connect` each returned HTTP 200 from the selected private IPv4. The connection used TLS 1.3. The reply and guest screen matched the dashboard's current run code. The dashboard recorded one session and zero remote devices.
- Stop returned HTTP 204, the launcher exited successfully, both listener ports refused subsequent connections and no trial photos remained. The [December 15 device rehearsal](../research/network-prototype-phase-1.md#live-results-on-december-15-2026) subsequently confirmed a phone scan from the screen, ordinary trust and guest Wi-Fi reachability. Phase 2 will test the physical printout on both networks.
