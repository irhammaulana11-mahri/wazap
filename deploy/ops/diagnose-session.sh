#!/usr/bin/env bash
# Diagnosa "QR WhatsApp tidak muncul" / sesi macet. HANYA MEMBACA: tidak mengubah apa pun, tidak mencetak nomor telepon, kredensial, isi QR, atau kata sandi.
# Memeriksa berurutan: proses PM2, kesehatan API/worker, engine (heartbeat dan kapasitas), status tiap sesi beserta penjelasan, riwayat transisi, baris QR, jaringan keluar ke WhatsApp
# (termasuk IPv4 vs IPv6), catatan OOM, dan baris penting log worker. Tiap temuan berlabel [TAG] dan ada penjelasan tindakan. Playbook: docs/07_DEPLOYMENT/RUNBOOK.md P21.
#
# Pemakaian:   deploy/ops/diagnose-session.sh [ID_SESI]        (tanpa ID: semua sesi yang belum dihapus, MAX_SESSIONS terbaru)
# Jalankan sebagai pengguna yang menjalankan PM2 (jangan sudo). Akses basis data: role cadangan read-only (~/.config/wazap-backup/backup.env, dibuat backup-setup.sh);
# bila tidak ada, set PSQL_CMD, mis. PSQL_CMD="sudo -u postgres psql -d wazap_prod".
# Env: MAX_SESSIONS(10; 1-200, jumlah sesi terbaru yang diperiksa) SCHEMA(gateway) PM2_API(wazap-api) PM2_WORKER(wazap-engine) API_PORT(3000) WORKER_HEALTH_PORT(8101) BACKUP_ENV PSQL_CMD NET_TARGET(web.whatsapp.com)
#      SKIP_PM2=1 SKIP_HEALTH=1 SKIP_NET=1 SKIP_OOM=1 SKIP_LOGS=1 (melewati bagian itu; untuk uji atau lingkungan terbatas)
# Kode keluar: 0 = tidak ada temuan berat (mungkin ada peringatan); 1 = ada temuan berat; 2 = salah konfigurasi (mis. basis data tidak terjangkau).
set -uo pipefail
SID="${1:-}"; S="${SCHEMA:-gateway}"; PA="${PM2_API:-wazap-api}"; PW="${PM2_WORKER:-wazap-engine}"; AP="${API_PORT:-3000}"; WP="${WORKER_HEALTH_PORT:-8101}"
NET="${NET_TARGET:-web.whatsapp.com}"; BENV="${BACKUP_ENV:-$HOME/.config/wazap-backup/backup.env}"
[[ "$S" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "SCHEMA tidak valid" >&2; exit 2; }
MAXS="${MAX_SESSIONS:-10}"; [[ "$MAXS" =~ ^[0-9]+$ ]] && [ "$MAXS" -ge 1 ] && [ "$MAXS" -le 200 ] || { echo "MAX_SESSIONS harus 1-200" >&2; exit 2; }
[ -z "$SID" ] || [[ "$SID" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]] || { echo "ID sesi harus UUID" >&2; exit 2; }
BAD=0; WARN=0; FINDINGS=()
ok()  { printf '  OK        %s\n' "$1"; }
inf() { printf '  INFO      %s\n' "$1"; }
warn(){ printf '  PERHATIAN %s\n' "$1"; WARN=$((WARN+1)); FINDINGS+=("PERHATIAN $1"); }
bad() { printf '  MASALAH   %s\n' "$1"; BAD=$((BAD+1)); FINDINGS+=("MASALAH $1"); }
mask() { sed -E 's/[0-9]{8,}/#/g'; }   # nomor telepon dan angka panjang tidak boleh lolos ke keluaran

# ---- akses basis data (read-only) ----
q() {
  if [ -n "${PSQL_CMD:-}" ]; then $PSQL_CMD -X -q -At -F '|' -v ON_ERROR_STOP=1 -c "$1"; return; fi
  ( set -a; . "$BENV"; set +a; PGPASSFILE="$PGPASSFILE" PGHOST="${PGHOST:-127.0.0.1}" PGPORT="${PGPORT:-5432}" PGCONNECT_TIMEOUT=5 \
    psql -X -q -At -F '|' -v ON_ERROR_STOP=1 -U "$BACKUP_PGUSER" -d "$PGDATABASE" -c "$1" )
}
if [ -z "${PSQL_CMD:-}" ] && [ ! -r "$BENV" ]; then echo "Tidak ada akses basis data: $BENV tidak terbaca. Jalankan backup-setup.sh, atau set PSQL_CMD (mis. 'sudo -u postgres psql -d wazap_prod')." >&2; exit 2; fi
q "select 1" >/dev/null 2>&1 || { echo "Tidak dapat terhubung ke basis data (periksa PSQL_CMD atau $BENV)." >&2; exit 2; }
echo "Diagnosa sesi WAZAP ($(date -u +%FT%TZ))${SID:+, sesi $SID}"

# ---- 1. proses PM2 ----
echo "== 1. Proses (PM2)"
if [ "${SKIP_PM2:-0}" = 1 ]; then inf "dilewati (SKIP_PM2=1)"
elif ! command -v pm2 >/dev/null 2>&1; then inf "pm2 tidak ada di PATH pengguna ini; lewati"
elif ! command -v node >/dev/null 2>&1; then inf "node tidak ada; pemeriksaan PM2 dilewati"
else
  rows="$(pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let l=[];try{l=JSON.parse(s.slice(s.indexOf("[")))}catch{}for(const n of process.argv.slice(1)){const p=l.find(x=>x.name===n);console.log(n+"|"+(p?[p.pm2_env.status,p.pm2_env.restart_time,Math.round((Date.now()-p.pm2_env.pm_uptime)/1000)].join("|"):"hilang||"))}})' "$PA" "$PW" 2>/dev/null)"
  while IFS='|' read -r name st rs up; do
    [ -n "$name" ] || continue
    if [ "$st" = hilang ]; then bad "[PM2] $name tidak ada di PM2 pengguna ini. Jangan jalankan dengan sudo; bila prosesnya milik root, pindahkan ke pengguna aplikasi (README produksi, aturan 1)."
    elif [ "$st" != online ]; then bad "[PM2] $name berstatus $st (restart: $rs)"
    else
      if [ "${rs:-0}" -ge 5 ]; then warn "[PM2] $name sering restart ($rs kali); periksa log dan OOM (bagian 7 dan 8)"; else ok "$name online, restart $rs, hidup ${up}s"; fi
      [ "${up:-999}" -ge 120 ] || inf "$name baru restart (${up}s lalu): sesi mungkin masih menyambung kembali"
    fi
  done <<<"$rows"
fi

# ---- 2. kesehatan ----
echo "== 2. Kesehatan"
if [ "${SKIP_HEALTH:-0}" = 1 ]; then inf "dilewati (SKIP_HEALTH=1)"; else
  c="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$WP/health/ready" 2>/dev/null)"; [ "$c" = 200 ] && ok "worker siap (/health/ready=200)" || bad "[WORKER] worker tidak siap (/health/ready=${c:-000}): engine tidak menempatkan sesi"
  c="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$AP/health/ready" 2>/dev/null)"; [ "$c" = 200 ] && ok "API siap (/health/ready=200)" || bad "[API] API tidak siap (/health/ready=${c:-000})"
fi

# ---- 3. engine ----
echo "== 3. Engine (heartbeat dan kapasitas)"
eng="$(q "SELECT node_name, status, EXTRACT(epoch FROM now()-heartbeat_at)::int, COALESCE(capacity_config->>'max_sessions','?'),
          (SELECT count(*) FROM $S.wa_sessions s WHERE s.engine_id = e.id AND s.status IN ('INITIALIZING','QR_REQUIRED','CONNECTING','CONNECTED','RECONNECTING'))
          FROM $S.engine_nodes e ORDER BY node_name" 2>&1)" || { bad "[DB] gagal membaca engine_nodes: $(printf '%s' "$eng" | head -1)"; eng=""; }
healthy=0
if [ -z "$eng" ]; then bad "[ENGINE] tidak ada engine terdaftar: worker belum pernah berjalan atau salah basis data"
else
  while IFS='|' read -r node st age max used; do
    [ -n "$node" ] || continue
    if [ "$st" = HEALTHY ] && [ "${age:-9999}" -le 60 ]; then
      healthy=$((healthy+1)); ok "$node: $st, heartbeat ${age}s lalu, sesi $used/$max"
      [[ "$max" =~ ^[0-9]+$ ]] && [ "$used" -ge "$max" ] && warn "[KAPASITAS] $node penuh ($used/$max): sesi baru menunggu penempatan"
    else warn "[ENGINE] $node: status $st, heartbeat ${age}s lalu (sehat bila HEALTHY dan <= 60s)"; fi
  done <<<"$eng"
  [ "$healthy" -ge 1 ] || bad "[ENGINE] tidak ada engine sehat: sesi tidak akan ditempatkan (cek worker: pm2 logs $PW)"
fi

# ---- 4. sesi ----
echo "== 4. Sesi"
where="s.status <> 'DELETED'"; [ -z "$SID" ] || where="$where AND s.id = '$SID'"
rows="$(q "SELECT s.id, left(s.session_name,24), s.status, COALESCE(s.status_reason,''), s.desired_state, (s.engine_id IS NOT NULL), EXTRACT(epoch FROM now()-s.updated_at)::int, t.status,
           COALESCE((SELECT EXTRACT(epoch FROM q.expires_at-now())::int FROM $S.session_qr q WHERE q.session_id = s.id),-99999),
           COALESCE((SELECT e.payload->>'code' FROM $S.wa_session_events e WHERE e.session_id = s.id AND e.payload ? 'code' ORDER BY e.id DESC LIMIT 1),'')
           FROM $S.wa_sessions s JOIN $S.tenants t ON t.id = s.tenant_id WHERE $where ORDER BY s.updated_at DESC LIMIT $MAXS" 2>&1)" || { bad "[DB] gagal membaca sesi: $(printf '%s' "$rows" | head -1)"; rows=""; }
FIRST_PROBLEM=""
if [ -z "$rows" ]; then inf "tidak ada sesi${SID:+ dengan ID itu} (sudah dihapus atau salah basis data)"; else
  while IFS='|' read -r id name st reason desired hasen secs tst qttl lcode; do
    [ -n "$id" ] || continue
    printf '  %s  %-24s %-18s alasan=%-22s niat=%s  %ss di status ini\n' "${id:0:8}" "$name" "$st" "${reason:--}" "$desired" "$secs"
    p=0
    if [ "$tst" != ACTIVE ]; then bad "[WORKSPACE] sesi ${id:0:8}: workspace berstatus $tst (PENDING/REJECTED/SUSPENDED/DELETED): semua akses ditolak sampai diaktifkan di konsol platform"; p=1; fi
    handled=0
    if [ "${lcode:-}" = 405 ] && [[ "$st" =~ ^(RECONNECTING|ERROR|INITIALIZING|PENDING_ASSIGNMENT)$ ]]; then
      bad "[VERSI-WA] sesi ${id:0:8}: WhatsApp menolak koneksi dengan kode 405 (QR tidak pernah dibuat). Penyebab: versi klien WhatsApp Web yang dipakai Baileys sudah kedaluwarsa. Perbaikan: pasang rilis backend dengan WA_WEB_VERSION=auto (ADR-057), atau patok WA_WEB_VERSION=x.y.z lalu restart worker; setelah itu tekan Hubungkan"
      p=1; handled=1
    elif [ -n "${lcode:-}" ] && [[ "$st" =~ ^(RECONNECTING|ERROR)$ ]]; then
      case "$lcode" in
        403) inf "kode putus terakhir sesi ${id:0:8}: 403 (WhatsApp melarang akses: akun atau IP dibatasi)" ;;
        408) inf "kode putus terakhir sesi ${id:0:8}: 408 (waktu habis: jaringan lambat)" ;;
        428) inf "kode putus terakhir sesi ${id:0:8}: 428 (koneksi tertutup)" ;;
        *) inf "kode putus terakhir sesi ${id:0:8}: $lcode" ;;
      esac
    fi
    [ "$handled" = 1 ] || case "$st" in
      CONNECTED) ok "sesi ${id:0:8} terhubung" ;;
      CREATED|DISCONNECTED) [ "$desired" = CONNECTED ] && { warn "[PENEMPATAN] sesi ${id:0:8} berniat tersambung tetapi berstatus $st: tekan Hubungkan"; p=1; } || inf "sesi ${id:0:8} tidak diminta tersambung (tekan Hubungkan untuk mendapat QR)" ;;
      PENDING_ASSIGNMENT) if [ "$secs" -gt 60 ]; then bad "[PENEMPATAN] sesi ${id:0:8} menunggu penempatan ${secs}s: engine mati, heartbeat basi, atau kapasitas penuh (lihat bagian 3)"; p=1; else inf "sesi ${id:0:8} baru menunggu penempatan (${secs}s)"; fi ;;
      INITIALIZING) if [ "$secs" -gt 90 ]; then bad "[INISIALISASI] sesi ${id:0:8} macet ${secs}s saat inisialisasi: engine tidak mencapai WhatsApp (jaringan keluar, DNS, IPv6, atau memori; lihat bagian 6 sampai 8)"; p=1; else inf "sesi ${id:0:8} sedang inisialisasi (${secs}s)"; fi ;;
      QR_REQUIRED)
        if [ "${qttl:--99999}" = -99999 ]; then bad "[QR-HILANG] sesi ${id:0:8} berstatus QR_REQUIRED tetapi tidak ada baris QR: engine belum/ tidak menulis QR (cek log worker)"; p=1
        elif [ "$qttl" -le 0 ]; then bad "[QR-KEDALUWARSA] sesi ${id:0:8}: QR kedaluwarsa $((-qttl))s lalu dan tidak disegarkan: engine berhenti menyegarkan QR (cek log worker); tekan Hubungkan ulang"; p=1
        else ok "sesi ${id:0:8}: QR tersedia (berlaku ${qttl}s lagi). Bila dashboard kosong: muat ulang halaman dan cek indikator Socket (QR diambil lewat GET /sessions/:id/qr)"; fi ;;
      CONNECTING) if [ "$secs" -gt 120 ]; then warn "[SAMBUNG-LAMA] sesi ${id:0:8} lama pada CONNECTING (${secs}s): jaringan lambat atau pairing tertahan"; p=1; else inf "sesi ${id:0:8} sedang menyambung (${secs}s)"; fi ;;
      RECONNECTING) warn "[RECONNECT] sesi ${id:0:8} sedang menyambung kembali (koneksi ke WhatsApp putus): cek jaringan (bagian 6); berhenti sendiri setelah batas percobaan"; p=1 ;;
      LOGGED_OUT) warn "[LOGGED_OUT] sesi ${id:0:8}: perangkat dicabut dari ponsel atau oleh WhatsApp; kredensial dihapus. Tekan Hubungkan lalu pindai QR baru"; p=1 ;;
      DISCONNECTING|DELETING) inf "sesi ${id:0:8} sedang ${st,,}" ;;
      ERROR)
        case "$reason" in
          qr_timeout) warn "[QR-TIMEOUT] sesi ${id:0:8}: QR dibuat tetapi tidak dipindai tepat waktu (WhatsApp berhenti menyegarkan QR setelah sekitar 1 sampai 2 menit). Ini penyebab paling umum 'QR hilang setelah beberapa lama': tekan Hubungkan lagi dan pindai dalam 1 menit" ;;
          max_reconnect_attempts) bad "[RECONNECT] sesi ${id:0:8}: gagal menyambung kembali berulang sampai batas: jaringan putus atau WhatsApp membatasi; cek bagian 6, lalu Hubungkan lagi" ;;
          connection_replaced) warn "[DIGANTI] sesi ${id:0:8}: koneksi digantikan (akun yang sama dipakai di tempat lain): tutup yang lain lalu Hubungkan" ;;
          bad_session) bad "[SESI-RUSAK] sesi ${id:0:8}: kredensial tersimpan rusak: hapus sesi lalu buat ulang dan pindai QR" ;;
          *) warn "[ERROR] sesi ${id:0:8} berstatus ERROR (alasan: ${reason:--}); lihat riwayat di bawah dan log worker" ;;
        esac; p=1 ;;
      *) inf "sesi ${id:0:8} berstatus $st" ;;
    esac
    [ "$p" = 1 ] && [ -z "$FIRST_PROBLEM" ] && FIRST_PROBLEM="$id"
  done <<<"$rows"
fi

# ---- 5. riwayat transisi ----
echo "== 5. Riwayat transisi (8 terakhir)${SID:+}"
target="${SID:-$FIRST_PROBLEM}"
if [ -z "$target" ]; then inf "tidak ada sesi bermasalah untuk diperiksa riwayatnya (beri ID sesi untuk memaksa)"; else
  ev="$(q "SELECT to_char(created_at AT TIME ZONE 'UTC','MM-DD HH24:MI:SS'), event_type, COALESCE(from_status,'-'), COALESCE(to_status,'-'), actor, left(payload::text,110)
           FROM $S.wa_session_events WHERE session_id = '$target' ORDER BY id DESC LIMIT 8" 2>&1)" || { bad "[DB] gagal membaca riwayat: $(printf '%s' "$ev" | head -1)"; ev=""; }
  printf '  sesi %s\n' "${target:0:8}"
  printf '%s\n' "$ev" | mask | awk -F'|' 'NF>=6 {printf "  %s UTC  %-22s %s -> %s  oleh %s  %s\n",$1,$2,$3,$4,$5,$6}'
fi

# ---- 6. jaringan keluar ----
echo "== 6. Jaringan keluar ke WhatsApp ($NET)"
if [ "${SKIP_NET:-0}" = 1 ]; then inf "dilewati (SKIP_NET=1)"; else
  d="$(curl -s -o /dev/null -m 8 -w '%{http_code} %{time_total}' "https://$NET" 2>/dev/null)"; dc="${d%% *}"; dt="${d##* }"
  c4="$(curl -4 -s -o /dev/null -m 8 -w '%{http_code}' "https://$NET" 2>/dev/null)"; c6="$(curl -6 -s -o /dev/null -m 8 -w '%{http_code}' "https://$NET" 2>/dev/null)"
  if [ "${dc:-000}" = 000 ]; then
    if [ "${c4:-000}" != 000 ]; then bad "[JARINGAN] koneksi bawaan gagal tetapi IPv4 berhasil: IPv6 rusak/tidak terjangkau dan mengganggu koneksi keluar (kasus yang pernah terjadi pada Telegram)"; else bad "[JARINGAN] server tidak dapat mencapai https://$NET (IPv4 dan IPv6 gagal): cek firewall keluar, DNS, atau gangguan penyedia"; fi
  else
    ok "https://$NET terjangkau (HTTP $dc, ${dt}s)"
    awk "BEGIN{exit !($dt > 3)}" && warn "[JARINGAN] koneksi ke $NET lambat (${dt}s): QR dan sambungan dapat kedaluwarsa sebelum selesai"
    [ "${c4:-000}" != 000 ] && [ "${c6:-000}" = 000 ] && inf "IPv4 OK, IPv6 gagal (wajar bila server tanpa IPv6; bermasalah hanya bila koneksi bawaan lambat atau gagal)"
  fi
fi

# ---- 7. OOM ----
echo "== 7. Catatan OOM (7 hari)"
oom=""; [ "${SKIP_OOM:-0}" = 1 ] || oom="$( (journalctl -k --since '7 days ago' -q 2>/dev/null || dmesg -T 2>/dev/null) | grep -i -E 'killed process|out of memory' | tail -3 )"
if [ "${SKIP_OOM:-0}" = 1 ]; then inf "dilewati (SKIP_OOM=1)"
elif [ -n "$oom" ]; then warn "[OOM] kernel pernah mematikan proses karena memori (server bersama dengan aplikasi lain):"; printf '%s\n' "$oom" | mask | sed 's/^/        /'
else inf "tidak ada catatan OOM yang terbaca (journalctl/dmesg mungkin butuh izin; tidak membuktikan tidak ada)"; fi

# ---- 8. log worker ----
echo "== 8. Log worker (peringatan dan galat, maks 8 baris)"
if [ "${SKIP_LOGS:-0}" = 1 ] || [ "${SKIP_PM2:-0}" = 1 ] || ! command -v pm2 >/dev/null 2>&1; then inf "dilewati"; else
  raw="$(pm2 logs "$PW" --lines 300 --nostream 2>/dev/null)"
  # waktu kejadian (UTC) dari kolom "time" (epoch ms) log JSON: baris lama dari sebelum restart tetap tersimpan di log PM2, jadi umur kejadian menentukan apakah masih berlangsung
  ms_of() { sed -nE 's/.*"time":([0-9]{13}).*/\1/p' | head -1; }
  hum() { while IFS= read -r l; do m="$(printf '%s' "$l" | ms_of)"; if [ -n "$m" ]; then printf '%s UTC %s\n' "$(date -u -d "@$((m/1000))" '+%m-%d %H:%M:%S' 2>/dev/null)" "$l"; else printf '%s\n' "$l"; fi; done; }
  dbl="$(printf '%s\n' "$raw" | grep -E 'ECONNREFUSED[^"]*:5432')"; dbn="$(printf '%s' "$dbl" | grep -c .)"
  if [ "${dbn:-0}" -gt 0 ]; then
    lm="$(printf '%s\n' "$dbl" | tail -1 | ms_of)"
    if [ -n "$lm" ]; then
      age=$(( ($(date +%s) - lm/1000) / 60 )); lt="$(date -u -d "@$((lm/1000))" '+%m-%d %H:%M:%S' 2>/dev/null)"
      if [ "$age" -le 30 ]; then warn "[DB] worker mencatat $dbn kali ECONNREFUSED ke PostgreSQL (127.0.0.1:5432); TERAKHIR $lt UTC (${age} menit lalu, masih baru): PostgreSQL sempat mati/restart atau kehabisan koneksi (cek: systemctl status postgresql; max_connections)"
      else inf "[DB] $dbn kali ECONNREFUSED ke PostgreSQL pada log lama; terakhir $lt UTC (${age} menit lalu), tidak terjadi lagi sejak itu"; fi
    else warn "[DB] worker mencatat $dbn kali ECONNREFUSED ke PostgreSQL (127.0.0.1:5432); waktu tidak terbaca dari log: PostgreSQL sempat mati/restart atau kehabisan koneksi"; fi
  fi
  # hanya baris level peringatan/galat atau galat jaringan; baris rutin penyapu (leasesExpired) dan sisa halaman HTML tidak ditampilkan
  lg="$(printf '%s\n' "$raw" | grep -E '"level":(40|50)|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET' | grep -v leasesExpired | tail -8 | hum | mask | cut -c1-230)"
  [ -n "$lg" ] && printf '%s\n' "$lg" | sed 's/^/  /' || inf "tidak ada baris peringatan/galat di 300 baris terakhir"
fi

echo "== Kesimpulan"
if [ "${#FINDINGS[@]}" = 0 ]; then echo "  Tidak ada temuan. Bila QR tetap tidak muncul di dashboard: muat ulang (Ctrl+F5), cek indikator Socket, dan tekan Hubungkan ulang."
else for f in "${FINDINGS[@]}"; do echo "  - $f"; done; echo "  Total: $BAD masalah, $WARN perhatian. Langkah lanjut: RUNBOOK P21."; fi
[ "$BAD" = 0 ]
