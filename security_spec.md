# Spesifikasi Keamanan Firestore — Posko Angkutan Nataru

## 1. Invarian Data
1. Pengguna tidak boleh membaca atau menulis data operasional tanpa akun terautentikasi dan peran terdaftar (`adm`, `pet`, `pim`) di `users/{uid}`, kecuali admin bootstrap terverifikasi.
2. Pengguna biasa (`pet`, `pim`) tidak dapat mengubah field `role` pada `users/{uid}`, atau mendaftarkan diri sebagai `adm` / `pet`.
3. Peran `pim` (Pimpinan) hanya memiliki akses baca pada `stations`, `classifications`, `settings`, `daily`, `incidents`, dan `history`, serta ditolak pada semua operasi tulis operasional.
4. Peran `pet` (Petugas) hanya dapat menulis `daily` dan `incidents`, dan ditolak saat mencoba mengubah `stations`, `classifications`, `settings`, `history`, atau `users`.
5. Setiap dokumen `daily` dan `incidents` wajib memiliki `updatedBy == request.auth.uid` serta timestamp server `request.time`.
6. Semua string memiliki batas panjang maksimum, ID dokumen divalidasi dengan regex aman (`^[a-zA-Z0-9_\-]+$`), dan tidak ada field bayangan (*ghost fields*) yang diizinkan.

## 2. Dirty Dozen (12 Payload Uji Penolakan)
1. **Self-Role Escalation**: User non-admin mengirim `POST /users/{uid}` dengan `{ role: 'adm' }` -> `PERMISSION_DENIED`.
2. **Role Tampering on Update**: Petugas mengirim `PATCH /users/{uid}` mengubah `{ role: 'adm' }` -> `PERMISSION_DENIED`.
3. **PII Leakage**: Petugas/Pimpinan membaca `GET /users/{otherUid}` atau `LIST /users` -> `PERMISSION_DENIED`.
4. **Email Spoofing**: Token dengan `email: 'lrtsumselop@gmail.com'` tetapi `email_verified: false` mencoba menulis `settings/main` -> `PERMISSION_DENIED`.
5. **Pimpinan Write Daily**: User `pim` menulis `daily/2026-12-11` -> `PERMISSION_DENIED`.
6. **Petugas Write Master Station**: User `pet` menambah `stations/st_14` -> `PERMISSION_DENIED`.
7. **Petugas Write Settings**: User `pet` mengubah `settings/main` -> `PERMISSION_DENIED`.
8. **Shadow Field Injection**: Petugas menulis `daily/2026-12-11` dengan tambahan field `{ isApproved: true }` -> `PERMISSION_DENIED`.
9. **Identity Spoofing on Incident**: Petugas menulis `incidents/inc_1` dengan `updatedBy: 'other_uid'` -> `PERMISSION_DENIED`.
10. **Timestamp Spoofing**: Petugas menulis `daily/2026-12-11` dengan `updatedAt` mundur 1 tahun (bukan `request.time`) -> `PERMISSION_DENIED`.
11. **ID Poisoning**: User mengirim dokumen dengan ID sepanjang 500 karakter atau karakter `../` -> `PERMISSION_DENIED`.
12. **Resource Exhaustion**: Petugas menulis `incidents/inc_2` dengan `description` > 1000 karakter -> `PERMISSION_DENIED`.
