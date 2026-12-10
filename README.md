# Rakit Kata

Game kata bergiliran untuk 2–4 pemain, dimainkan di browser dengan ruang undangan dan sinkronisasi langsung.

## Menjalankan

1. Pasang Node.js 20 atau lebih baru.
2. Jalankan `npm start` dari folder proyek.
3. Buka `http://localhost:4173` di browser.
4. Untuk bermain bersama di jaringan yang sama, host dapat membagikan alamat server dan kode ruang kepada pemain lain.

Server menyimpan ruang aktif di `data/rooms.json` agar permainan bisa dipulihkan setelah pemain menyambung ulang atau server dimulai kembali. Simpan cadangan file tersebut jika ingin mempertahankan sesi.

## Cara kerja

- `server.js` menyediakan halaman, API ruang, Server-Sent Events, autentikasi token ruang, serta penyimpanan sesi.
- `src/game.js` menangani distribusi ubin, validasi papan/kata, bonus, skor, dan akhir permainan.
- `public/` berisi antarmuka permainan. Server menjadi sumber kebenaran; klien tidak dapat mengubah skor atau rak pemain secara langsung.

## Batasan MVP

- Kamus saat ini berisi daftar kata English umum yang tertanam di `src/game.js`, bukan kamus lengkap turnamen. Kata yang tidak terdapat di daftar akan ditolak; daftar ini perlu diganti atau diperluas sebelum rilis publik.
- Distribusi ubin dan nilai poin menggunakan varian English standar. UI dan instruksi menggunakan Bahasa Indonesia.
- Ruang dapat dimainkan oleh siapa pun yang memiliki alamat server dan kode undangan. Untuk deployment publik, tambahkan HTTPS, pembatasan laju permintaan, dan kebijakan penyimpanan/retensi ruang.
- Server-Sent Events mengirim keadaan permainan langsung ke browser; aksi pemain dikirim lewat HTTP.
- Setiap giliran memiliki batas waktu 2 menit. Jika habis, server otomatis melewati giliran dan menyinkronkan keadaan terbaru.
- Host dapat menutup ruang untuk semua pemain dari tombol **Tutup ruang**.
- Ubin dapat dipindahkan dengan drag-and-drop; memilih ubin lalu mengetuk kotak tetap tersedia untuk layar sentuh.

## Aturan yang diterapkan

- Papan 15 × 15, kantong 100 ubin, rak hingga 7 ubin, dan bonus papan standar.
- Kata pertama harus melewati kotak tengah. Kata dan semua kata silang yang terbentuk harus terdapat di kamus MVP.
- Bonus kotak hanya dipakai untuk ubin yang baru diletakkan. Memakai 7 ubin dalam satu langkah memberi bonus 50 poin.
- Ubin kosong bernilai 0, namun dapat mewakili huruf pilihan pemain.
- Ubin dapat ditukar jika kantong masih memiliki setidaknya 7 ubin. Permainan selesai setelah dua putaran penuh tanpa langkah kata, atau ketika kantong kosong dan seorang pemain menghabiskan raknya.
