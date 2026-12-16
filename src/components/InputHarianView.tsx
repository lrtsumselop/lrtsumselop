import React, { useEffect, useMemo, useState } from 'react';
import {
  dateKey,
  HF,
  resolvePoskoConfig,
  resolveStoredPoskoConfig
} from '../constants/initialData';
import {
  createIncident,
  removeIncident,
  saveDailyRecord
} from '../services/firestoreService';
import {
  Classification,
  DailyRecord,
  Incident,
  MainSettings,
  Station,
  TripData,
  PoskoConfig
} from '../types';
import { N } from '../constants/initialData';

interface InputHarianViewProps {
  stations: Station[];
  classifications: Classification[];
  dailyMap: Record<string, DailyRecord>;
  incidents: Incident[];
  settings: MainSettings;
  poskoConfig?: PoskoConfig;
  onToast: (msg: string) => void;
}

type InputTab = 'all' | 'pnp' | 'trip' | 'gg';

export const InputHarianView: React.FC<InputHarianViewProps> = ({
  stations,
  classifications,
  dailyMap,
  incidents,
  settings,
  poskoConfig,
  onToast
}) => {
  const posko = useMemo(
    () => poskoConfig ? resolveStoredPoskoConfig(poskoConfig) : resolvePoskoConfig(settings, 2026),
    [settings, poskoConfig]
  );

  const defaultDate = useMemo(() => {
    const n = new Date();
    const todayMid = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    return dateKey(
      todayMid >= posko.startDate && todayMid <= posko.endDate
        ? todayMid
        : posko.startDate
    );
  }, [posko.startDate, posko.endDate]);

  const [selectedDate, setSelectedDate] = useState<string>(defaultDate);
  const [tab, setTab] = useState<InputTab>('all');
  const [saving, setSaving] = useState(false);

  const [passengers, setPassengers] = useState<Record<string, string>>({});
  const [trip, setTrip] = useState<Record<string, string>>({
    sa: '',
    rg: '',
    tb: '',
    bt: '',
    dt: ''
  });

  const [incClass, setIncClass] = useState<string>('');
  const [incTime, setIncTime] = useState<string>('');
  const [incLoc, setIncLoc] = useState<string>('');
  const [incTrain, setIncTrain] = useState<string>('');
  const [incDesc, setIncDesc] = useState<string>('');
  const [incFollowUp, setIncFollowUp] = useState<string>('');

  // Keep selected date aligned if admin changes active Posko profile
  useEffect(() => {
    setSelectedDate(defaultDate);
  }, [defaultDate]);

  // Populate fields when date or dailyMap updates
  useEffect(() => {
    const rec = dailyMap[selectedDate];
    const nextPax: Record<string, string> = {};
    stations.forEach((st) => {
      const val = rec?.passengers?.[st.id] ?? rec?.passengers?.[st.name];
      nextPax[st.id] = val != null ? String(val) : '';
    });
    setPassengers(nextPax);

    const t = rec?.trip;
    setTrip({
      sa: t && t.sa != null ? String(t.sa) : '',
      rg: t && t.rg != null ? String(t.rg) : '',
      tb: t && t.tb != null ? String(t.tb) : '',
      bt: t && t.bt != null ? String(t.bt) : '',
      dt: t && t.dt != null ? String(t.dt) : ''
    });
  }, [selectedDate, dailyMap, stations]);

  const dateInfoText = useMemo(() => {
    if (!selectedDate) return '';
    const x = new Date(`${selectedDate}T00:00`);
    if (posko.mode === 'nataru') {
      const Y = x.getMonth() >= 6 ? x.getFullYear() : x.getFullYear() - 1;
      const seasonPosko = poskoConfig?.type === 'nataru' && poskoConfig.year === Y
        ? resolveStoredPoskoConfig(poskoConfig)
        : resolvePoskoConfig(settings, Y);
      const d = Math.round(
        (Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) -
          Date.UTC(
            seasonPosko.startDate.getFullYear(),
            seasonPosko.startDate.getMonth(),
            seasonPosko.startDate.getDate()
          )) /
          864e5
      );
      return d >= 0 && d < seasonPosko.totalDays
        ? `${HF[x.getDay()]} · ${seasonPosko.dayHLabel(d)} · ${seasonPosko.shortName}`
        : `${HF[x.getDay()]} · Di luar periode ${seasonPosko.dayShort(0)} s.d. ${seasonPosko.dayShort(seasonPosko.totalDays - 1)}`;
    }
    const d = Math.round(
      (Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) -
        Date.UTC(
          posko.startDate.getFullYear(),
          posko.startDate.getMonth(),
          posko.startDate.getDate()
        )) /
        864e5
    );
    return d >= 0 && d < posko.totalDays
      ? `${HF[x.getDay()]} · ${posko.dayHLabel(d)} · ${posko.shortName}`
      : `${HF[x.getDay()]} · Input tanggal di luar rentang ${posko.shortName}`;
  }, [selectedDate, posko, settings, poskoConfig]);

  const totalPassengers = useMemo(
    () =>
      Object.values(passengers).reduce(
        (acc, val) => acc + (Number(val) || 0),
        0
      ),
    [passengers]
  );

  const tripStats = useMemo(() => {
    const rg = Number(trip.rg) || 0;
    const tb = Number(trip.tb) || 0;
    const bt = Number(trip.bt) || 0;
    const dt = Number(trip.dt) || 0;
    const T = rg + tb;
    return {
      T,
      pctBt: T ? ((bt / T) * 100).toFixed(1) : '0',
      pctDt: T ? ((dt / T) * 100).toFixed(1) : '0'
    };
  }, [trip]);

  const dayIncidents = useMemo(
    () => incidents.filter((x) => x.date === selectedDate),
    [incidents, selectedDate]
  );

  const showPnp = tab === 'all' || tab === 'pnp';
  const showTrip = tab === 'all' || tab === 'trip';
  const showGg = tab === 'all' || tab === 'gg';

  const handleSaveAll = async () => {
    if (!selectedDate) {
      onToast('Pilih tanggal terlebih dahulu');
      return;
    }
    setSaving(true);
    let savedCount = 0;
    let savedTrips = false;

    try {
      const existing = dailyMap[selectedDate];
      let nextPax: Record<string, number> = existing?.passengers || {};
      let nextTrip: TripData = existing?.trip || {
        sa: 0,
        rg: 0,
        tb: 0,
        bt: 0,
        dt: 0,
        total: 0
      };
      let shouldWriteDaily = false;

      if (showPnp) {
        const pObj: Record<string, number> = {};
        let hasAnyPnp = false;
        stations.forEach((st) => {
          const val = passengers[st.id];
          if (val !== '' && val != null) {
            pObj[st.id] = Math.max(0, Math.round(Number(val) || 0));
            hasAnyPnp = true;
          }
        });
        if (hasAnyPnp || existing) {
          nextPax = pObj;
          shouldWriteDaily = true;
          if (hasAnyPnp) savedCount++;
        }
      }

      if (showTrip) {
        const hasAnyTrip = Object.values(trip).some((v) => v !== '');
        if (hasAnyTrip || existing) {
          const rg = Math.max(0, Math.round(Number(trip.rg) || 0));
          const tb = Math.max(0, Math.round(Number(trip.tb) || 0));
          nextTrip = {
            sa: Math.max(0, Math.round(Number(trip.sa) || 0)),
            rg,
            tb,
            bt: Math.max(0, Math.round(Number(trip.bt) || 0)),
            dt: Math.max(0, Math.round(Number(trip.dt) || 0)),
            total: rg + tb
          };
          shouldWriteDaily = true;
          if (hasAnyTrip) {
            savedCount++;
            savedTrips = true;
          }
        }
      }

      if (shouldWriteDaily) {
        await saveDailyRecord(selectedDate, nextPax, nextTrip);
      }

      if (showGg && incDesc.trim()) {
        if (!incClass || !incLoc) {
          onToast('Pilih klasifikasi dan lokasi gangguan terlebih dahulu');
          setSaving(false);
          return;
        }
        await createIncident({
          date: selectedDate,
          classification: incClass,
          time: incTime,
          location: incLoc,
          trainNo: incTrain,
          description: incDesc.trim(),
          followUp: incFollowUp.trim()
        });
        setIncClass('');
        setIncLoc('');
        setIncTime('');
        setIncDesc('');
        setIncFollowUp('');
        setIncTrain('');
        savedCount++;
      }

      const hasPassengerData = Object.keys(nextPax).length > 0;
      onToast(savedTrips && !hasPassengerData
        ? 'Perjalanan KA tersimpan. Penumpang belum diisi; buka tab Penumpang dan isi angka per stasiun agar garis penumpang tampil.'
        : savedCount > 0
          ? 'Data harian tersimpan'
          : 'Belum ada data yang diisi');
    } catch {
      onToast('Gagal menyimpan data harian');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="inp">
      <div className="box">
        <h2>
          <span className="mi">event</span>Tanggal Data
        </h2>
        <div className="date-row">
          <input
            type="date"
            id="dt"
            className="nataru-input"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
          />
          {dateInfoText && (
            <div className="date-badge">
              <span className="mi">calendar_today</span>
              <span>{dateInfoText}</span>
            </div>
          )}
        </div>
      </div>

      <div className="tabs">
        {[
          { id: 'all' as const, icon: 'select_all', label: 'Semua' },
          { id: 'pnp' as const, icon: 'groups', label: 'Penumpang' },
          { id: 'trip' as const, icon: 'route', label: 'Perjalanan' },
          { id: 'gg' as const, icon: 'warning', label: 'Gangguan' }
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? 'on' : ''}
            onClick={() => setTab(item.id)}
          >
            <span className="mi">{item.icon}</span>
            {item.label}
          </button>
        ))}
      </div>

      {showPnp && (
        <div className="box">
          <h2>
            <span className="mi">groups</span>Penumpang per Stasiun
          </h2>
          <div className="g">
            {stations.map((st) => (
              <div key={st.id}>
                <label>{st.name}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  className="nataru-input"
                  value={passengers[st.id] ?? ''}
                  onChange={(e) =>
                    setPassengers((prev) => ({
                      ...prev,
                      [st.id]: e.target.value
                    }))
                  }
                />
              </div>
            ))}
          </div>
          <div className="tot">
            Total penumpang<b>{N(totalPassengers)}</b>
          </div>
        </div>
      )}

      {showTrip && (
        <div className="box">
          <h2>
            <span className="mi">route</span>Data Perjalanan KA
          </h2>
          <div className="g">
            {[
              ['sa', 'Sarana operasi (trainset)'],
              ['rg', 'Perjalanan reguler'],
              ['tb', 'Perjalanan tambahan'],
              ['bt', 'KA berangkat tepat'],
              ['dt', 'KA datang tepat']
            ].map(([k, label]) => (
              <div key={k}>
                <label>{label}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  className="nataru-input"
                  value={trip[k] ?? ''}
                  onChange={(e) =>
                    setTrip((prev) => ({
                      ...prev,
                      [k]: e.target.value
                    }))
                  }
                />
              </div>
            ))}
          </div>
          <div className="tot">
            <span>Total perjalanan</span>
            <div className="flex items-baseline gap-3 flex-wrap justify-end">
              <span className="text-xs font-semibold text-[#5c6f8c]">
                Berangkat tepat {tripStats.pctBt}% · Datang tepat{' '}
                {tripStats.pctDt}%
              </span>
              <b>{N(tripStats.T)} KA</b>
            </div>
          </div>
        </div>
      )}

      {showGg && (
        <div className="box">
          <h2>
            <span className="mi">warning</span>Gangguan Perjalanan
          </h2>
          <div className="g">
            <div>
              <label>Klasifikasi</label>
              <select
                className="nataru-select"
                value={incClass}
                onChange={(e) => setIncClass(e.target.value)}
              >
                <option value="" disabled hidden>-</option>
                {classifications.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>Waktu/Jam</label>
              <input
                type="time"
                className="nataru-input"
                value={incTime}
                onChange={(e) => setIncTime(e.target.value)}
              />
            </div>
            <div>
              <label>Lokasi</label>
              <select
                className="nataru-select"
                value={incLoc}
                onChange={(e) => setIncLoc(e.target.value)}
              >
                <option value="" disabled hidden>-</option>
                {stations.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>KA terganggu</label>
              <input
                type="text"
                className="nataru-input"
                placeholder="mis. KA 125"
                value={incTrain}
                onChange={(e) => setIncTrain(e.target.value)}
              />
            </div>
          </div>

          <div className="mt-3">
            <label className="field-label">Uraian Gangguan</label>
            <textarea
              rows={3}
              className="nataru-textarea"
              placeholder="Tuliskan uraian gangguan (isi bila ada gangguan baru)..."
              value={incDesc}
              onChange={(e) => setIncDesc(e.target.value)}
            />
          </div>

          <div className="mt-3 mb-2">
            <label className="field-label">Tindak Lanjut</label>
            <textarea
              rows={2}
              className="nataru-textarea"
              placeholder="Tindakan penanganan..."
              value={incFollowUp}
              onChange={(e) => setIncFollowUp(e.target.value)}
            />
          </div>

          <div className="mt-2 mb-3">
            <button
              type="button"
              className="btn sec"
              disabled={saving}
              onClick={async () => {
                if (!incClass || !incLoc) {
                  onToast('Pilih klasifikasi dan lokasi gangguan terlebih dahulu');
                  return;
                }
                if (!incDesc.trim()) {
                  onToast('Isi uraian gangguan terlebih dahulu');
                  return;
                }
                setSaving(true);
                try {
                  await createIncident({
                    date: selectedDate,
                    classification: incClass,
                    time: incTime,
                    location: incLoc,
                    trainNo: incTrain,
                    description: incDesc.trim(),
                    followUp: incFollowUp.trim()
                  });
                  setIncClass('');
                  setIncLoc('');
                  setIncTime('');
                  setIncTrain('');
                  setIncDesc('');
                  setIncFollowUp('');
                  onToast('Gangguan ditambahkan');
                } catch {
                  onToast('Gagal menambah gangguan');
                } finally {
                  setSaving(false);
                }
              }}
            >
              <span className="mi">add_circle</span>Tambah Gangguan
            </button>
          </div>

          <div style={{ marginTop: 12 }}>
            {dayIncidents.length ? (
              dayIncidents.map((x) => (
                <div className="nataru-row" key={x.id}>
                  <span>
                    <b>{x.classification}</b> · {x.time || '-'} · {x.location}
                    {x.trainNo ? ` · ${x.trainNo}` : ''}
                    <br />
                    <small>{x.description}</small>
                  </span>
                  <button
                    type="button"
                    className="btn s"
                    title="Hapus gangguan"
                    onClick={async () => {
                      await removeIncident(x.id);
                      onToast('Gangguan dihapus');
                    }}
                  >
                    <span className="mi">delete</span>
                  </button>
                </div>
              ))
            ) : (
              <small style={{ color: 'var(--mut)' }}>
                Belum ada gangguan pada tanggal ini.
              </small>
            )}
          </div>
        </div>
      )}

      <div className="sbar">
        <button
          type="button"
          className="btn"
          disabled={saving}
          onClick={handleSaveAll}
        >
          <span className="mi">save</span>
          {saving ? 'Menyimpan...' : 'Simpan Data'}
        </button>
      </div>
    </section>
  );
};
