#!/usr/bin/env bash
# Mengaktifkan notifikasi Telegram untuk PEMILIK PLATFORM (pendaftaran workspace baru menunggu persetujuan; ADR-058) tanpa sudo: menambahkan PLATFORM_TELEGRAM_BOT_TOKEN dan
# PLATFORM_TELEGRAM_CHAT_ID ke api.env (0600), mengirim satu pesan uji, dan mengingatkan restart API. Token TIDAK dicetak dan tidak perlu ditempel ke chat.
# Sumber nilai: (a) FROM_MONITOR=1 menyalin TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID dari monitor.env (bot dan obrolan yang sama dengan alarm server), atau (b) input tersembunyi.
# Menolak bila api.env sudah memuat nilai (tidak menimpa); membuat cadangan api.env.bak-<waktu> (0600) sebelum mengubah.
#
# Pemakaian:   DRY_RUN=1 deploy/production/bin/platform-notify-setup.sh   lalu   [FROM_MONITOR=1] deploy/production/bin/platform-notify-setup.sh
# Env: WAZAP_ENV_DIR(/var/lib/wazap/env) MONITOR_ENV($HOME/.config/wazap-monitor/monitor.env) FROM_MONITOR(0) SEND_TEST(1) NOTIFY(deploy/ops/notify.sh)
# Masukan interaktif (dua baris bila stdin bukan terminal): token bot, ID obrolan. Setelah berhasil: pm2 restart wazap-api --update-env.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"
DIR="${WAZAP_ENV_DIR:-/var/lib/wazap/env}"; API_ENV="$DIR/api.env"; MON="${MONITOR_ENV:-$HOME/.config/wazap-monitor/monitor.env}"; NOTIFY="${NOTIFY:-$ROOT/deploy/ops/notify.sh}"
TOKEN_RE='^[0-9]{5,15}:[A-Za-z0-9_-]{30,64}$'; CHAT_RE='^(-?[0-9]{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$'
[ -f "$API_ENV" ] && [ -r "$API_ENV" ] && [ -w "$API_ENV" ] || { echo "api.env tidak ada atau tidak dapat dibaca/ditulis: $API_ENV (jalankan sebagai pengguna aplikasi, bukan sudo)" >&2; exit 2; }
cur() { grep -E "^$1=" "$API_ENV" | head -1 | cut -d= -f2- | tr -d "\"' " || true; }
if [ -n "$(cur PLATFORM_TELEGRAM_BOT_TOKEN)" ] || [ -n "$(cur PLATFORM_TELEGRAM_CHAT_ID)" ]; then echo "api.env sudah memuat PLATFORM_TELEGRAM_*: tidak ditimpa (hapus barisnya secara manual bila sengaja mengganti)." >&2; exit 2; fi

if [ "${DRY_RUN:-0}" = 1 ]; then
  echo "[dry-run] sumber nilai: FROM_MONITOR=1 menyalin dari $MON; selain itu input tersembunyi (token bot, ID obrolan)"
  echo "[dry-run] cadangan $API_ENV.bak-<waktu> (0600), lalu menambahkan PLATFORM_TELEGRAM_BOT_TOKEN dan PLATFORM_TELEGRAM_CHAT_ID ke $API_ENV (0600)"
  echo "[dry-run] mengirim satu pesan uji (SEND_TEST=${SEND_TEST:-1}), lalu: pm2 restart wazap-api --update-env"; exit 0
fi

if [ "${FROM_MONITOR:-0}" = 1 ]; then
  [ -r "$MON" ] || { echo "monitor.env tidak terbaca: $MON" >&2; exit 2; }
  TOKEN="$(grep -E '^TELEGRAM_BOT_TOKEN=' "$MON" | head -1 | cut -d= -f2- | tr -d "\"' " || true)"; CHAT="$(grep -E '^TELEGRAM_CHAT_ID=' "$MON" | head -1 | cut -d= -f2- | tr -d "\"' " || true)"
  [ -n "$TOKEN" ] && [ -n "$CHAT" ] || { echo "monitor.env tidak memuat TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID" >&2; exit 2; }
else
  ask() { if [ -t 0 ]; then read -rsp "$1: " "$2"; echo >&2; else read -r "$2" || true; fi; }
  ask "Token bot Telegram (dari @BotFather; tidak tampil)" TOKEN
  ask "ID obrolan/grup Telegram (angka, grup biasanya diawali minus)" CHAT
fi
TOKEN="$(printf '%s' "$TOKEN" | tr -d '[:space:]')"; CHAT="$(printf '%s' "$CHAT" | tr -d '[:space:]')"
[[ "$TOKEN" =~ $TOKEN_RE ]] || { echo "format token bot tidak valid (bentuk 123456789:AA...); api.env tidak diubah" >&2; exit 2; }
[[ "$CHAT" =~ $CHAT_RE ]] || { echo "ID obrolan harus angka (grup diawali '-') atau @namakanal; api.env tidak diubah" >&2; exit 2; }

umask 077
BK="$API_ENV.bak-$(date -u +%Y%m%dT%H%M%SZ)"; cp -p "$API_ENV" "$BK"; chmod 600 "$BK"
TMP="$(mktemp "$DIR/.api.env.XXXXXX")"; chmod 600 "$TMP"
{ grep -v -E '^(PLATFORM_TELEGRAM_BOT_TOKEN|PLATFORM_TELEGRAM_CHAT_ID)=' "$API_ENV" || true
  printf 'PLATFORM_TELEGRAM_BOT_TOKEN=%s\nPLATFORM_TELEGRAM_CHAT_ID=%s\n' "$TOKEN" "$CHAT"; } > "$TMP"
mv -f "$TMP" "$API_ENV"; chmod 600 "$API_ENV"
echo "api.env diperbarui (0600); cadangan: $BK (berisi isi lama; hapus bila tidak diperlukan). Nilai rahasia tidak dicetak." >&2

if [ "${SEND_TEST:-1}" = 1 ] && [ -x "$NOTIFY" ]; then
  T="$(mktemp)"; chmod 600 "$T"; printf 'TELEGRAM_BOT_TOKEN=%s\nTELEGRAM_CHAT_ID=%s\n' "$TOKEN" "$CHAT" > "$T"
  if MON_ENV_FILE="$T" "$NOTIFY" INFO "Notifikasi pemilik platform WAZAP aktif" "Pesan uji dari platform-notify-setup.sh. Mulai sekarang pendaftaran workspace baru yang menunggu persetujuan dan peristiwa keamanan konsol platform (login, kode salah, akun terkunci, perubahan penting) diberitahukan ke obrolan ini."; then
    echo "Pesan uji dikirim: periksa Telegram. Bila TIDAK masuk, periksa token/ID dan bahwa bot sudah dimulai (/start) atau ditambahkan ke grup." >&2
  else echo "PERINGATAN: pengiriman pesan uji GAGAL (api.env tetap diperbarui); periksa token/ID dan bot." >&2; fi
  rm -f "$T"
fi
unset TOKEN CHAT
echo "Langkah berikut: pm2 restart wazap-api --update-env   (restart API hanya sebentar; sesi WhatsApp di worker tidak terpengaruh)." >&2
echo "Uji: daftarkan akun uji di halaman daftar (mode REGISTRATION_APPROVAL=required); pesan 'Pendaftaran workspace baru menunggu persetujuan' harus masuk dalam beberapa detik." >&2
