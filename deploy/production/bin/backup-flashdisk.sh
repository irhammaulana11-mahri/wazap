#!/usr/bin/env bash
# Salinan cadangan ke FLASHDISK, TERENKRIPSI (gpg AES256), tanpa sudo: cadangan database terbaru + (opsional) folder pustaka media, dalam satu "set" bertanda waktu.
# Menutup kelemahan cadangan yang masih satu server. Setiap berkas dienkripsi lalu DIVERIFIKASI (didekripsi ulang dan sha256-nya dibandingkan dengan aslinya) SEBELUM set dianggap
# selesai; set ditulis ke folder sementara lalu di-rename (tidak ada set setengah jadi). Hanya set lama milik skrip ini yang dipangkas, setelah set baru terbukti utuh.
# Frasa sandi TIDAK PERNAH di argumen/environment/log: dari berkas 0600 (GPG_PASSPHRASE_FILE) atau input tersembunyi. Tanpa frasa sandi cadangan tidak dapat dibuka: simpan di password manager.
#
# Pemakaian:  FD_MOUNT=/mnt/fd GPG_PASSPHRASE_FILE=$HOME/.config/wazap-backup/fd.pass deploy/production/bin/backup-flashdisk.sh     (DRY_RUN=1 untuk melihat rencana)
# Env: FD_MOUNT (WAJIB: titik mount flashdisk; harus titik mount aktif dan perangkat BERBEDA dari / , BACKUP_DIR, dan folder media)
#      BACKUP_ENV($HOME/.config/wazap-backup/backup.env; BACKUP_DIR dibaca dari sini) BACKUP_DIR(override) WAZAP_ENV_DIR(/var/lib/wazap/env; MEDIA_STORAGE_DIR dibaca dari api.env)
#      MEDIA_DIR(override) INCLUDE_MEDIA(auto|1|0; auto = ikut bila folder media ada isinya) FD_MAX_MEDIA_MB(2048) KEEP_SETS(4) FD_DIR(wazap-backup; folder di flashdisk)
#      GPG_PASSPHRASE_FILE (0600) STATE_FILE($HOME/.local/state/wazap-backup/flashdisk.last) NOTIFY(deploy/ops/notify.sh; kirim INFO/WARN ke Telegram bila ada)
# Pemulihan: lihat LANGKAH-PEMULIHAN.txt di tiap set dan docs RUNBOOK P24. Setelah selesai: `sync && umount $FD_MOUNT` lalu simpan flashdisk di tempat lain.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"
FD="${FD_MOUNT:-}"; FDD="${FD_DIR:-wazap-backup}"; KEEP="${KEEP_SETS:-4}"; STATE="${STATE_FILE:-$HOME/.local/state/wazap-backup/flashdisk.last}"
BENV="${BACKUP_ENV:-$HOME/.config/wazap-backup/backup.env}"; ENVDIR="${WAZAP_ENV_DIR:-/var/lib/wazap/env}"; NOTIFY="${NOTIFY:-$ROOT/deploy/ops/notify.sh}"
MAXMEDIA="${FD_MAX_MEDIA_MB:-2048}"; INC="${INCLUDE_MEDIA:-auto}"
die() { echo "GAGAL: $*" >&2; [ -x "$NOTIFY" ] && [ "${NOTIFY_FAILURE:-1}" = 1 ] && "$NOTIFY" WARN "Salinan flashdisk WAZAP GAGAL" "$*" >/dev/null 2>&1 || true; exit 1; }
cfg() { echo "GAGAL (konfigurasi): $*" >&2; exit 2; }
for b in gpg tar sha256sum mountpoint df stat; do command -v "$b" >/dev/null 2>&1 || cfg "perintah '$b' tidak ada"; done
[[ "$KEEP" =~ ^[0-9]+$ ]] && [ "$KEEP" -ge 1 ] || cfg "KEEP_SETS harus bilangan bulat >= 1"
[[ "$FDD" =~ ^[A-Za-z0-9._-]+$ ]] || cfg "FD_DIR hanya boleh huruf, angka, titik, garis bawah, dan minus"
case "$INC" in auto|1|0) ;; *) cfg "INCLUDE_MEDIA harus auto, 1, atau 0" ;; esac
[ -n "$FD" ] || cfg "FD_MOUNT wajib diisi (titik mount flashdisk, mis. /mnt/fd)"
[ -d "$FD" ] && mountpoint -q "$FD" || cfg "FD_MOUNT ($FD) bukan titik mount aktif: colokkan dan mount flashdisk dulu (agar salinan tidak tertulis ke disk server)"
[ -w "$FD" ] || cfg "FD_MOUNT ($FD) tidak dapat ditulis oleh pengguna ini"

# ---- sumber: cadangan database dan folder media ----
envv() { [ -r "$2" ] && grep -E "^$1=" "$2" | head -1 | cut -d= -f2- | tr -d "\"' " || true; }
BK="${BACKUP_DIR:-$(envv BACKUP_DIR "$BENV")}"; [ -n "$BK" ] || cfg "BACKUP_DIR tidak diketahui (isi BACKUP_DIR atau pastikan $BENV memuatnya)"; [ -d "$BK" ] || cfg "folder cadangan tidak ada: $BK"
MEDIA="${MEDIA_DIR:-$(envv MEDIA_STORAGE_DIR "$ENVDIR/api.env")}"
DUMP="$(ls -1t "$BK"/*.dump 2>/dev/null | head -n1 || true)"; [ -n "$DUMP" ] || die "tidak ada berkas cadangan (*.dump) di $BK"
[ -f "$DUMP.sha256" ] && ( cd "$BK" && sha256sum -c --quiet "$(basename "$DUMP").sha256" >/dev/null 2>&1 ) || die "checksum cadangan terbaru ($(basename "$DUMP")) tidak cocok atau hilang: tidak disalin (jangan menyebarkan cadangan rusak)"
DUMP_SHA="$(sha256sum "$DUMP" | cut -d' ' -f1)"
useMedia=0
if [ "$INC" != 0 ] && [ -n "$MEDIA" ] && [ -d "$MEDIA" ] && [ -n "$(find "$MEDIA" -type f -print -quit 2>/dev/null)" ]; then useMedia=1; elif [ "$INC" = 1 ]; then cfg "INCLUDE_MEDIA=1 tetapi folder media kosong atau tidak ada ($MEDIA)"; fi
MEDIA_MB=0; [ "$useMedia" = 1 ] && MEDIA_MB=$(( ( $(du -sb "$MEDIA" | cut -f1) + 1048575 ) / 1048576 ))
[ "$MEDIA_MB" -le "$MAXMEDIA" ] || die "folder media ${MEDIA_MB} MB melebihi FD_MAX_MEDIA_MB (${MAXMEDIA}); naikkan batas atau gunakan INCLUDE_MEDIA=0"

# ---- flashdisk harus perangkat FISIK lain ----
dev() { stat -c %d "$1"; }
[ "$(dev "$FD")" != "$(dev /)" ] || cfg "flashdisk ($FD) satu perangkat dengan / : bukan perangkat terpisah"
[ "$(dev "$FD")" != "$(dev "$BK")" ] || cfg "flashdisk ($FD) satu perangkat dengan folder cadangan ($BK): salinan harus di perangkat lain"
[ "$useMedia" = 0 ] || [ "$(dev "$FD")" != "$(dev "$MEDIA")" ] || cfg "flashdisk ($FD) satu perangkat dengan folder media ($MEDIA)"
NEED=$(( ($(stat -c %s "$DUMP") + 1048575) / 1048576 + MEDIA_MB + 16 )); FREE="$(df -Pm "$FD" | awk 'NR==2{print $4}')"
[ "${FREE:-0}" -ge "$NEED" ] || die "ruang flashdisk kurang: butuh sekitar ${NEED} MB, tersedia ${FREE:-0} MB (pangkas set lama atau gunakan flashdisk lebih besar)"

if [ "${DRY_RUN:-0}" = 1 ]; then
  echo "[dry-run] cadangan database: $(basename "$DUMP") (checksum cocok); media: $([ "$useMedia" = 1 ] && echo "$MEDIA (${MEDIA_MB} MB)" || echo tidak disertakan)"
  echo "[dry-run] tujuan: $FD/$FDD/set-<waktu>/ (terenkripsi AES256, diverifikasi, ruang bebas ${FREE} MB, butuh ~${NEED} MB); set lama dipangkas menyisakan $KEEP"; exit 0
fi

# ---- frasa sandi: berkas 0600 atau input tersembunyi; disalin ke berkas sementara privat yang dihapus saat keluar ----
umask 077
PT="$(mktemp -p "${XDG_RUNTIME_DIR:-/dev/shm}" .wazap-fd.XXXXXX 2>/dev/null || mktemp)"; chmod 600 "$PT"
SETDIR=""; cleanup() { rm -f "$PT"; [ -z "$SETDIR" ] || rm -rf "$SETDIR.partial"; }; trap cleanup EXIT
if [ -n "${GPG_PASSPHRASE_FILE:-}" ]; then
  [ -f "$GPG_PASSPHRASE_FILE" ] || cfg "GPG_PASSPHRASE_FILE tidak ada: $GPG_PASSPHRASE_FILE"
  [ "$(stat -c %a "$GPG_PASSPHRASE_FILE")" = 600 ] && [ "$(stat -c %u "$GPG_PASSPHRASE_FILE")" = "$(id -u)" ] || cfg "$GPG_PASSPHRASE_FILE harus berizin 600 dan milik Anda (chmod 600)"
  tr -d '\r\n' < "$GPG_PASSPHRASE_FILE" > "$PT"
elif [ -t 0 ]; then
  read -rsp "Frasa sandi enkripsi (tidak tampil; simpan di password manager): " P1; echo >&2; read -rsp "Ulangi frasa sandi: " P2; echo >&2
  [ "$P1" = "$P2" ] || cfg "frasa sandi tidak sama"; printf '%s' "$P1" > "$PT"; unset P1 P2
else cfg "frasa sandi tidak tersedia: isi GPG_PASSPHRASE_FILE (berizin 600) atau jalankan di terminal"; fi
[ "$(wc -c < "$PT")" -ge 12 ] || cfg "frasa sandi minimal 12 karakter"
G=(gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$PT")
enc() { "${G[@]}" --symmetric --cipher-algo AES256 --compress-algo none -o "$2" "$1"; }
dec() { "${G[@]}" --decrypt "$1"; }

# ---- set baru ----
TS="$(date -u +%Y%m%dT%H%M%SZ)"; NAME="set-$TS"; i=1; while [ -e "$FD/$FDD/$NAME" ] || [ -e "$FD/$FDD/$NAME.partial" ]; do i=$((i+1)); NAME="set-$TS-$i"; done
SETDIR="$FD/$FDD/$NAME"; mkdir -p "$FD/$FDD" "$SETDIR.partial/db"
B="$(basename "$DUMP")"
enc "$DUMP" "$SETDIR.partial/db/$B.gpg" || die "enkripsi cadangan database gagal"
[ "$(dec "$SETDIR.partial/db/$B.gpg" | sha256sum | cut -d' ' -f1)" = "$DUMP_SHA" ] || die "VERIFIKASI GAGAL: hasil dekripsi cadangan database tidak sama dengan aslinya (flashdisk rusak?); set tidak dibuat"
cp -p "$DUMP.sha256" "$SETDIR.partial/db/$B.sha256"
MEDIA_FILE=""; MEDIA_SHA=""
if [ "$useMedia" = 1 ]; then
  MEDIA_FILE="media-$TS.tar.gpg"; SHAF="$(mktemp)"
  { tar -C "$MEDIA" -cf - . | tee >(sha256sum | cut -d' ' -f1 > "$SHAF") | "${G[@]}" --symmetric --cipher-algo AES256 --compress-algo none -o "$SETDIR.partial/$MEDIA_FILE"; } || { rm -f "$SHAF"; die "enkripsi folder media gagal"; }
  for _ in $(seq 100); do [ -s "$SHAF" ] && break; sleep 0.1; done                       # substitusi proses selesai sedikit setelah pipa utama
  MEDIA_SHA="$(cat "$SHAF")"; rm -f "$SHAF"; [[ "$MEDIA_SHA" =~ ^[0-9a-f]{64}$ ]] || die "gagal menghitung sha256 arsip media"
  [ "$(dec "$SETDIR.partial/$MEDIA_FILE" | sha256sum | cut -d' ' -f1)" = "$MEDIA_SHA" ] || die "VERIFIKASI GAGAL: hasil dekripsi arsip media tidak sama dengan aslinya; set tidak dibuat"
  dec "$SETDIR.partial/$MEDIA_FILE" | tar -tf - >/dev/null 2>&1 || die "VERIFIKASI GAGAL: arsip media hasil dekripsi tidak dapat dibaca"
fi
{ echo "Set salinan flashdisk WAZAP"; echo "dibuat (UTC): $(date -u +%FT%TZ)"; echo "database: db/$B.gpg  sha256 asli: $DUMP_SHA"; [ -z "$MEDIA_FILE" ] || echo "media: $MEDIA_FILE  sha256 arsip asli: $MEDIA_SHA  ($MEDIA_MB MB)"; echo "enkripsi: gpg simetris AES256; frasa sandi TIDAK disimpan di sini."; } > "$SETDIR.partial/MANIFEST.txt"
cat > "$SETDIR.partial/LANGKAH-PEMULIHAN.txt" <<TXT
Pemulihan dari set ini (butuh frasa sandi yang Anda simpan di password manager):
1. Database:  gpg -d db/$B.gpg > $B   (lalu: sha256sum -c $B.sha256 di folder yang sama)
   Pulihkan ke basis data sementara dan buktikan utuh: deploy/ops/restore-drill.sh $B  (lihat docs/07_DEPLOYMENT/BACKUP_RESTORE.md dan RUNBOOK P14).
2. Media:     mkdir media-pulih && gpg -d ${MEDIA_FILE:-media-*.tar.gpg} | tar -C media-pulih -xf -   (lalu salin ke MEDIA_STORAGE_DIR; nama berkas = UUID)
3. Kunci master CREDENTIAL_ENCRYPTION_KEYS TIDAK ada di sini (sengaja): tanpanya sesi WhatsApp tidak dapat dibuka walau cadangan utuh.
TXT
mv "$SETDIR.partial" "$SETDIR"; SETDIR=""                                         # atomik: set selesai hanya setelah semua terverifikasi

# ---- pangkas set lama (hanya folder bernama set-<waktu> milik skrip ini) ----
mapfile -t SETS < <(find "$FD/$FDD" -maxdepth 1 -type d -regextype posix-extended -regex '.*/set-[0-9]{8}T[0-9]{6}Z(-[0-9]+)?' -printf '%f\n' | sort)
if [ "${#SETS[@]}" -gt "$KEEP" ]; then for old in "${SETS[@]:0:${#SETS[@]}-KEEP}"; do rm -rf "${FD:?}/$FDD/$old"; echo "set lama dihapus: $old" >&2; done; fi
mkdir -p "$(dirname "$STATE")"; chmod 700 "$(dirname "$STATE")" 2>/dev/null || true
printf '%s %s\n' "$(date -u +%FT%TZ)" "$NAME" > "$STATE.tmp" && mv -f "$STATE.tmp" "$STATE"; chmod 600 "$STATE"
sync
echo "Selesai: $FD/$FDD/$NAME (database$([ -n "$MEDIA_FILE" ] && echo " + media ${MEDIA_MB} MB"), terenkripsi dan terverifikasi). Set tersimpan: $(find "$FD/$FDD" -maxdepth 1 -type d -name 'set-*' | wc -l) (batas $KEEP)." >&2
echo "Langkah berikut: sync && umount $FD   lalu simpan flashdisk di TEMPAT LAIN (bukan di samping server). Frasa sandi hanya ada pada Anda." >&2
[ -x "$NOTIFY" ] && "$NOTIFY" INFO "Salinan flashdisk WAZAP selesai" "$NAME (database$([ -n "$MEDIA_FILE" ] && echo " + media ${MEDIA_MB} MB"); terenkripsi dan terverifikasi). Cabut dan simpan flashdisk di tempat lain." >/dev/null 2>&1 || true
