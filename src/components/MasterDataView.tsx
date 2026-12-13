import React, { useState } from 'react';
import { ROLE_LABELS } from '../constants/initialData';
import {
  addClassification,
  addStation,
  adminCreateUserAccount,
  removeClassification,
  removeStation,
  removeUserInvite,
  removeUserProfile,
  renameStation,
  seedInitialData,
  updateUserRole
} from '../services/firestoreService';
import {
  Classification,
  MainSettings,
  Station,
  UserInvite,
  UserProfile,
  UserRole,
} from '../types';

interface MasterDataViewProps {
  stations: Station[];
  classifications: Classification[];
  settings: MainSettings;
  users: UserProfile[];
  invites: UserInvite[];
  currentUid: string;
  onToast: (msg: string) => void;
}

export const MasterDataView: React.FC<MasterDataViewProps> = ({
  stations,
  classifications,
  settings,
  users,
  invites,
  currentUid,
  onToast
}) => {
  const [newStation, setNewStation] = useState('');
  const [newClassification, setNewClassification] = useState('');
  const [editingStationId, setEditingStationId] = useState<string | null>(null);
  const [editingStationName, setEditingStationName] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('pet');
  const [userFormErr, setUserFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const handleAddStation = async () => {
    const trimmed = newStation.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const nextOrder =
        stations.length > 0
          ? Math.max(...stations.map((s) => s.order)) + 1
          : 1;
      await addStation(trimmed, nextOrder);
      setNewStation('');
      onToast('Stasiun ditambahkan');
    } catch {
      onToast('Gagal menambah stasiun');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStationName = async (st: Station) => {
    const trimmed = editingStationName.trim();
    if (!trimmed) {
      setEditingStationId(null);
      return;
    }
    try {
      await renameStation(st.id, trimmed, st.order);
      setEditingStationId(null);
      onToast('Nama stasiun diperbarui');
    } catch {
      onToast('Gagal mengubah nama stasiun');
    }
  };

  const handleAddClassification = async () => {
    const trimmed = newClassification.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const nextOrder =
        classifications.length > 0
          ? Math.max(...classifications.map((c) => c.order)) + 1
          : 1;
      await addClassification(trimmed, nextOrder);
      setNewClassification('');
      onToast('Klasifikasi ditambahkan');
    } catch {
      onToast('Gagal menambah klasifikasi');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDefaults = async () => {
    setBusy(true);
    try {
      await seedInitialData(true);
      onToast('Master stasiun dan klasifikasi disinkronkan ke Firestore');
    } catch {
      onToast('Gagal menyinkronkan data awal');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateUser = async () => {
    setUserFormErr('');
    const cleanEmail = newUserEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setUserFormErr(
        'Masukkan alamat email yang valid (mis. rendi@instansi.id).'
      );
      return;
    }
    if (newUserPassword && newUserPassword.length < 6) {
      setUserFormErr(
        'Jika mengisi kata sandi, minimal 6 karakter (atau kosongkan agar pengguna membuat/memakai sandinya sendiri).'
      );
      return;
    }

    setBusy(true);
    try {
      const res = await adminCreateUserAccount(
        cleanEmail,
        newUserPassword,
        newUserName,
        newUserRole
      );
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      if (res.status === 'created') {
        onToast('Akun pengguna dibuat dan langsung aktif untuk login');
      } else if (res.status === 'linked') {
        onToast('Akun Firebase terhubung ke sistem dan siap login');
      } else {
        onToast(
          'Undangan disimpan. Pengguna bisa login dengan sandi Firebase-nya atau tab Aktivasi Akun.'
        );
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/invalid-email') {
        setUserFormErr('Format email tidak valid.');
      } else if (code === 'auth/operation-not-allowed') {
        setUserFormErr(
          'Aktifkan Email/Password terlebih dahulu di Firebase Console.'
        );
      } else {
        setUserFormErr(
          (err as Error)?.message || 'Gagal mendaftarkan pengguna.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="mst">
      <div className="box">
        <h2>
          <span className="mi">location_city</span>Master Stasiun
        </h2>
        <div className="nataru-row" style={{ borderBottom: 0, paddingTop: 0 }}>
          <input
            type="text"
            className="nataru-input"
            placeholder="Nama stasiun baru"
            value={newStation}
            onChange={(e) => setNewStation(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddStation();
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={handleAddStation}
          >
            <span className="mi">add</span>Tambah
          </button>
        </div>

        <div className="rt mt-2">
          <table>
            <thead>
              <tr>
                <th style={{ width: 56 }}>No</th>
                <th>Nama</th>
                <th className="r" style={{ width: 110 }}>
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>
              {stations.map((st, idx) => (
                <tr key={st.id}>
                  <td>{idx + 1}</td>
                  <td>
                    {editingStationId === st.id ? (
                      <div className="flex gap-2 items-center">
                        <input
                          type="text"
                          className="nataru-input"
                          style={{ padding: '5px 9px' }}
                          value={editingStationName}
                          onChange={(e) =>
                            setEditingStationName(e.target.value)
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveStationName(st);
                            if (e.key === 'Escape') setEditingStationId(null);
                          }}
                          autoFocus
                        />
                        <button
                          type="button"
                          className="ib"
                          title="Simpan"
                          onClick={() => handleSaveStationName(st)}
                        >
                          <span className="mi">check</span>
                        </button>
                      </div>
                    ) : (
                      <b>{st.name}</b>
                    )}
                  </td>
                  <td className="r nw">
                    <button
                      type="button"
                      className="ib"
                      title="Ubah nama"
                      onClick={() => {
                        setEditingStationId(st.id);
                        setEditingStationName(st.name);
                      }}
                    >
                      <span className="mi">edit</span>
                    </button>
                    <button
                      type="button"
                      className="ib dn"
                      title="Hapus"
                      onClick={async () => {
                        await removeStation(st.id);
                        onToast('Stasiun dihapus');
                      }}
                    >
                      <span className="mi">delete</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="box">
        <h2>
          <span className="mi">category</span>Klasifikasi Gangguan
        </h2>
        <div className="nataru-row" style={{ borderBottom: 0, paddingTop: 0 }}>
          <input
            type="text"
            className="nataru-input"
            placeholder="Klasifikasi baru"
            value={newClassification}
            onChange={(e) => setNewClassification(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddClassification();
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={handleAddClassification}
          >
            <span className="mi">add</span>Tambah
          </button>
        </div>

        <div className="rt mt-2">
          <table>
            <thead>
              <tr>
                <th style={{ width: 56 }}>No</th>
                <th>Nama</th>
                <th className="r" style={{ width: 80 }}>
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>
              {classifications.map((kl, idx) => (
                <tr key={kl.id}>
                  <td>{idx + 1}</td>
                  <td>
                    <b>{kl.name}</b>
                  </td>
                  <td className="r">
                    <button
                      type="button"
                      className="ib dn"
                      title="Hapus"
                      onClick={async () => {
                        await removeClassification(kl.id);
                        onToast('Klasifikasi dihapus');
                      }}
                    >
                      <span className="mi">delete</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: 12, color: 'var(--mut)', marginTop: 10 }}>
          Sarana, Prasarana, dan Persinyalan merupakan kategori utama; kategori
          lain dapat disesuaikan sesuai kebutuhan operasional posko.
        </p>
      </div>

      <div className="box">
        <h2>
          <span className="mi">manage_accounts</span>Manajemen Pengguna (Super Admin)
        </h2>
        <p style={{ fontSize: 12, color: 'var(--mut)', marginTop: -4, marginBottom: 12 }}>
          Tambahkan akun pengguna langsung dari sini tanpa perlu ke Firebase Console. Isi kata sandi min. 6 karakter untuk membuat akun siap pakai, atau kosongkan jika akun sudah ada di Firebase / ingin diaktivasi sendiri oleh pengguna.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.15fr_1.3fr_1.05fr_0.85fr_auto] gap-3 items-end mb-3">
          <div>
            <label className="field-label">Nama Lengkap</label>
            <input
              type="text"
              className="nataru-input"
              placeholder="mis. Rendi Pratama"
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label">Email Login</label>
            <input
              type="email"
              className="nataru-input"
              placeholder="rendi@instansi.id"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label">Kata Sandi (Opsional)</label>
            <input
              type="password"
              className="nataru-input"
              placeholder="Min. 6 karakter"
              value={newUserPassword}
              onChange={(e) => setNewUserPassword(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label">Peran</label>
            <select
              className="nataru-select"
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as UserRole)}
            >
              <option value="pet">Petugas</option>
              <option value="pim">Pimpinan</option>
              <option value="adm">Admin</option>
            </select>
          </div>
          <div>
            <button
              type="button"
              className="btn w-full justify-center"
              disabled={busy}
              onClick={handleCreateUser}
            >
              <span className="mi">person_add</span>Daftarkan Akun
            </button>
          </div>
        </div>

        {userFormErr && (
          <div className="mb-3 rounded-xl bg-[#fdecec] border border-[#f5c2c2] px-3 py-2 text-xs font-semibold text-[#b91c1c]">
            {userFormErr}
          </div>
        )}

        <div className="rt">
          <table>
            <thead>
              <tr>
                <th style={{ width: 56 }}>No</th>
                <th>Nama</th>
                <th>Email</th>
                <th style={{ width: 160 }}>Peran</th>
                <th className="r" style={{ width: 70 }}>
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>
              {users.length ? (
                users.map((u, idx) => (
                  <tr key={u.uid}>
                    <td>{idx + 1}</td>
                    <td>
                      <b>{u.displayName}</b>
                      {u.uid === currentUid && (
                        <span className="tg" style={{ marginLeft: 6 }}>
                          Anda
                        </span>
                      )}
                    </td>
                    <td>{u.email}</td>
                    <td>
                      <select
                        className="nataru-select sm"
                        value={u.role}
                        onChange={async (e) => {
                          const nextRole = e.target.value as UserRole;
                          await updateUserRole(u.uid, u.displayName, nextRole);
                          onToast(
                            `Peran ${u.displayName} diubah ke ${ROLE_LABELS[nextRole]}`
                          );
                        }}
                      >
                        <option value="adm">Admin</option>
                        <option value="pet">Petugas</option>
                        <option value="pim">Pimpinan</option>
                      </select>
                    </td>
                    <td className="r">
                      {u.uid !== currentUid && (
                        <button
                          type="button"
                          className="ib dn"
                          title="Cabut akses pengguna"
                          onClick={async () => {
                            await removeUserProfile(u.uid);
                            onToast(`Akses ${u.displayName} dicabut`);
                          }}
                        >
                          <span className="mi">delete</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={5}
                    style={{ textAlign: 'center', color: 'var(--mut)' }}
                  >
                    Belum ada daftar pengguna aktif.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {invites.length > 0 && (
          <div className="mt-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5c6f8c] mb-2">
              Menunggu Login / Aktivasi Pertama ({invites.length})
            </h3>
            <div className="rt">
              <table>
                <thead>
                  <tr>
                    <th>Nama</th>
                    <th>Email</th>
                    <th style={{ width: 140 }}>Peran</th>
                    <th className="r" style={{ width: 70 }}>
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invites.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        <b>{inv.displayName}</b>
                      </td>
                      <td>{inv.email}</td>
                      <td>
                        <span className="tg">{ROLE_LABELS[inv.role]}</span>
                      </td>
                      <td className="r">
                        <button
                          type="button"
                          className="ib dn"
                          title="Batalkan undangan"
                          onClick={async () => {
                            await removeUserInvite(inv.id);
                            onToast(`Undangan ${inv.email} dihapus`);
                          }}
                        >
                          <span className="mi">delete</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="mt-3 flex items-center justify-between flex-wrap gap-2">
          <small style={{ color: 'var(--mut)' }}>
            UID Anda: <code>{currentUid}</code>
          </small>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn sec"
              disabled={busy}
              onClick={handleSeedDefaults}
            >
              <span className="mi">cloud_sync</span>Isi Ulang Master
            </button>
          </div>
        </div>
      </div>

    </section>
  );
};
