#!/usr/bin/env bash
# Memindahkan SEMUA jalur konfigurasi WAZAP dari titik mount lama ke titik mount baru (mis. /srv/backup-data -> /srv/data) setelah drive di-mount ulang di nama baru (ADR-064).
# Hanya MENGUBAH nilai jalur di berkas konfigurasi WAZAP milik pengguna aplikasi (tanpa sudo); TIDAK me-mount, tidak memindahkan data, dan tidak menyentuh aplikasi lain di drive yang sama.
#   api.env, worker.env : MEDIA_STORAGE_DIR
#   backup.env          : BACKUP_DIR, BACKUP_MOUNTPOINT
#   monitor.env         : MON_BACKUP_DIR, MON_DISK_PATHS
# Aman: (1) NEW_MOUNT harus titik mount AKTIF; (2) setiap jalur hasil penggantian harus sudah ada sebagai folder (membuktikan data utuh di nama baru); (3) SEMUA berkas diperiksa
# dulu, bila ada yang bermasalah TIDAK ADA yang diubah; (4) cadangan <berkas>.bak-<waktu> (0600) lalu tulis atomik; (5) hanya awalan jalur utuh yang diganti (/srv/backup-data-lama TIDAK ikut);
# (6) idempoten; (7) nilai lain (token, kata sandi) tidak dibaca ke keluaran: hanya kunci jalur yang dicetak.
#
# Pemakaian:   DRY_RUN=1 deploy/production/bin/data-mount-migrate.sh   lalu tanpa DRY_RUN
# Env: OLD_MOUNT(/srv/backup-data) NEW_MOUNT(/srv/data) WAZAP_ENV_DIR(/var/lib/wazap/env) BACKUP_ENV($HOME/.config/wazap-backup/backup.env) MONITOR_ENV($HOME/.config/wazap-monitor/monitor.env)
# Setelah berhasil: pm2 restart wazap-api wazap-engine --update-env; lalu DRY_RUN=1 backup-run.sh dan verify.sh. Baris crontab yang masih memuat jalur lama hanya dilaporkan.
set -euo pipefail
OLD="${OLD_MOUNT:-/srv/backup-data}"; NEW="${NEW_MOUNT:-/srv/data}"; ENVDIR="${WAZAP_ENV_DIR:-/var/lib/wazap/env}"
BENV="${BACKUP_ENV:-$HOME/.config/wazap-backup/backup.env}"; MENV="${MONITOR_ENV:-$HOME/.config/wazap-monitor/monitor.env}"
die() { echo "GAGAL: $*" >&2; exit 2; }
for v in "$OLD" "$NEW"; do [[ "$v" == /* && "$v" != / && "$v" =~ ^[A-Za-z0-9_./@+-]+$ ]] || die "jalur harus absolut, bukan /, dan hanya huruf/angka/_ . / @ + - (didapat: $v)"; done
OLD="${OLD%/}"; NEW="${NEW%/}"; [ "$OLD" != "$NEW" ] || die "OLD_MOUNT dan NEW_MOUNT sama"
case "$NEW/" in "$OLD"/*) die "NEW_MOUNT tidak boleh berada di dalam OLD_MOUNT" ;; esac
mountpoint -q "$NEW" || die "NEW_MOUNT $NEW bukan titik mount aktif (drive belum di-mount di nama baru?)"

declare -A KEYS=( ["$ENVDIR/api.env"]="MEDIA_STORAGE_DIR" ["$ENVDIR/worker.env"]="MEDIA_STORAGE_DIR" ["$BENV"]="BACKUP_DIR BACKUP_MOUNTPOINT" ["$MENV"]="MON_BACKUP_DIR MON_DISK_PATHS" )
ORDER=("$ENVDIR/api.env" "$ENVDIR/worker.env" "$BENV" "$MENV")
# Mengganti awalan utuh: "$OLD" diikuti akhir nilai, "/" atau pemisah spasi (untuk daftar jalur).
swap() { local v="$1" out="" tok; for tok in $v; do case "$tok" in "$OLD") tok="$NEW" ;; "$OLD"/*) tok="$NEW${tok#"$OLD"}" ;; esac; out+="${out:+ }$tok"; done; printf '%s' "$out"; }
getv() { grep -E "^$2=" "$1" | head -1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' || true; }

PLAN=(); changed=0
for f in "${ORDER[@]}"; do
  if [ ! -e "$f" ]; then echo "lewati (tidak ada): $f" >&2; continue; fi
  [ -r "$f" ] && [ -w "$f" ] || die "berkas tidak dapat dibaca/ditulis: $f (jalankan sebagai pengguna aplikasi, bukan sudo)"
  for k in ${KEYS[$f]}; do
    v="$(getv "$f" "$k")"; [ -n "$v" ] || continue
    nv="$(swap "$v")"; [ "$nv" != "$v" ] || { echo "tanpa perubahan: $f $k" >&2; continue; }
    for p in $nv; do case "$p" in "$NEW"|"$NEW"/*) [ -d "$p" ] || die "$k di $f menjadi $p yang TIDAK ADA sebagai folder: data belum utuh di nama baru; tidak ada yang diubah" ;; esac; done
    raw="$(grep -E "^$k=" "$f" | head -1 | cut -d= -f2-)"; q=""; case "${raw:0:1}" in '"'|"'") q="${raw:0:1}" ;; esac   # kutip asli dipertahankan (daftar jalur berspasi harus tetap dikutip)
    echo "$f: $k  $v  ->  $nv" >&2; PLAN+=("$f|$k|$q$nv$q"); changed=1
  done
done
if [ "$changed" = 0 ]; then echo "Tidak ada jalur yang perlu diubah." >&2; exit 0; fi
if [ "${DRY_RUN:-0}" = 1 ]; then echo "[dry-run] cadangan <berkas>.bak-<waktu> (0600) lalu nilai di atas ditulis atomik." >&2; exit 0; fi

umask 077; ts="$(date -u +%Y%m%dT%H%M%SZ)"; declare -A done_f=()
for e in "${PLAN[@]}"; do
  f="${e%%|*}"; rest="${e#*|}"; k="${rest%%|*}"; nv="${rest#*|}"
  if [ -z "${done_f[$f]:-}" ]; then cp -p "$f" "$f.bak-$ts"; chmod 600 "$f.bak-$ts"; done_f[$f]=1; echo "cadangan: $f.bak-$ts (hapus bila tidak diperlukan)" >&2; fi
  tmp="$(mktemp "$(dirname "$f")/.mig.XXXXXX")"; chmod 600 "$tmp"
  NV="$nv" K="$k" awk 'BEGIN{FS=OFS="="} $1==ENVIRON["K"] && !s {print ENVIRON["K"] "=" ENVIRON["NV"]; s=1; next} {print}' "$f" > "$tmp"
  mv -f "$tmp" "$f"; chmod 600 "$f"
done
echo "Selesai. Langkah berikut: pm2 restart wazap-api wazap-engine --update-env   (restart worker memutus sesi WhatsApp 10-15 dtk; jam sepi), lalu DRY_RUN=1 deploy/production/bin/backup-run.sh dan verify.sh." >&2
CR="$( (crontab -l 2>/dev/null || true) | grep -F "$OLD" | sed 's/^/  /' || true)"
[ -z "$CR" ] || echo "PERHATIAN: crontab masih memuat $OLD (tidak diubah otomatis; ubah dengan crontab -e):"$'\n'"$CR" >&2
