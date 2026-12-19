# Catatan Optimasi Performa

Tidak ada fitur yang dihapus. Yang berubah: layers.js, brushes.js, app.js, styles/main.css.
(index.html dan modul lain tidak berubah. Kode asli tersimpan di zip yang Anda unggah.)

## Perubahan
1. Cache layer inkremental: goresan baru hanya ditambahkan ke cache, tidak membangun ulang semua goresan (layers.js, app.js).
2. Undo/redo copy-on-write: kanvas layer hanya disalin bila isinya berubah; goresan disalin dangkal, bukan JSON-clone. Undo hanya merender ulang layer yang berubah (app.js, layers.js).
3. Cache animasi: kunci memakai frameIndex % loopFrames, LRU, dengan anggaran memori (lebih kecil di layar sentuh). Sebelumnya cache tidak pernah terpakai dan tiap frame mengalokasikan kanvas baru (layers.js).
4. Kuas translucent: kanvas sementara hanya memproses area goresan (clip), tidak lagi 1200x1200 penuh; scratch tidak di-resize bolak-balik (brushes.js).
5. Preview kuas di-cache dan digambar lazy saat terlihat (brushes.js, app.js).
6. Thumbnail layer di-cache dan diperbarui ditunda ~0,14 detik (layers.js, app.js).
7. Rect viewport tidak dibaca tiap pointermove; kursor kuas digerakkan lewat transform (app.js).
8. Garis seleksi (marching ants) ~30 fps; animasi gaya kontinu dibatasi ~30 fps hanya di layar sentuh (app.js).
9. Seleksi: bake goresan hanya di area selectionBounds dan memakai ulang kanvas (app.js).
10. CSS: backdrop-filter dihapus dari bar/popover (latar sudah 92-96% pekat); blur modal hanya di desktop; content-visibility untuk daftar kuas (main.css).

## Hasil uji (jsdom + kanvas CPU, bukan browser asli)
- renderStroke lama vs baru: 211/211 identik piksel (semua kuas, animasi, kuas custom, stamp gambar).
- Aplikasi penuh, 31 langkah interaksi: identik, tanpa error JS.
- Mesin layer + 36 kombinasi animasi: identik.
- Waktu per goresan (commit + composite, 1200x1200): lama 51 ms -> 475 ms setelah 100 goresan; baru 6 ms -> 4,5 ms.
- Memori animasi: lama naik ~41 MB/frame; baru datar.
