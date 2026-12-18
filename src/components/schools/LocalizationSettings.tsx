"use client";

import { useState, type FormEvent } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import {
  SUPPORTED_CURRENCIES,
  SUPPORTED_LOCALES,
  SUPPORTED_TIMEZONES,
  type SchoolLocalizationSettings,
} from "@/lib/localization";

type Props = {
  slug: string;
  initialSettings: SchoolLocalizationSettings;
};

export default function LocalizationSettings({ slug, initialSettings }: Props) {
  const [settings, setSettings] = useState(initialSettings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/schools/${encodeURIComponent(slug)}/settings`, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timezone: settings.timezone,
          locale: settings.locale,
          currency_code: settings.currency_code,
          date_format: settings.date_format,
          time_format: settings.time_format,
          datetime_format: settings.datetime_format,
          number_format: settings.number_format,
          week_start: settings.week_start,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((body as { error?: string }).error ?? "parametres_non_enregistres");
      setSettings((body as { settings: SchoolLocalizationSettings }).settings);
      setNotice("Paramètres de localisation enregistrés.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "parametres_non_enregistres");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className={styles.manager} style={{ maxWidth: 900 }}>
      <div className={styles.pageHeader}><div className={styles.pageIntro}><h2 className={styles.title}>Région</h2></div></div>
      <div className={styles.panel}><div className={styles.panelBody}>
      <div className={styles.formGrid}>
        <label className={styles.field}>
          Langue
          <select className={styles.select} value={settings.locale} onChange={(event) => setSettings({ ...settings, locale: event.target.value })}>
            {SUPPORTED_LOCALES.map((locale) => <option key={locale} value={locale}>{locale}</option>)}
          </select>
        </label>
        <label className={styles.field}>
          Fuseau horaire
          <select className={styles.select} value={settings.timezone} onChange={(event) => setSettings({ ...settings, timezone: event.target.value })}>
            {SUPPORTED_TIMEZONES.map((timezone) => <option key={timezone} value={timezone}>{timezone}</option>)}
          </select>
        </label>
        <label className={styles.field}>
          Devise
          <select className={styles.select} value={settings.currency_code} onChange={(event) => setSettings({ ...settings, currency_code: event.target.value })}>
            {SUPPORTED_CURRENCIES.map((currency) => (
              <option key={currency.code} value={currency.code}>{currency.code} — {currency.name} ({currency.symbol})</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Format de date
          <select className={styles.select} value={settings.date_format} onChange={(event) => setSettings({ ...settings, date_format: event.target.value })}>
            <option value="DD/MM/YYYY">DD/MM/YYYY</option>
            <option value="YYYY-MM-DD">YYYY-MM-DD</option>
            <option value="MM/DD/YYYY">MM/DD/YYYY</option>
          </select>
        </label>
        <label className={styles.field}>
          Format horaire
          <select className={styles.select} value={settings.time_format} onChange={(event) => setSettings({ ...settings, time_format: event.target.value })}>
            <option value="HH:mm">HH:mm</option>
            <option value="HH:mm:ss">HH:mm:ss</option>
          </select>
        </label>
        <label className={styles.field}>
          Premier jour de la semaine
          <select className={styles.select} value={settings.week_start} onChange={(event) => setSettings({ ...settings, week_start: Number(event.target.value) })}>
            <option value={1}>Lundi</option>
            <option value={0}>Dimanche</option>
          </select>
        </label>
      </div>
      <p className={styles.hint}>La devise ne change que l’affichage.</p>
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
      <div className={styles.actions}>
        <button type="submit" disabled={saving} className={styles.button}>
          {saving ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
      </div></div>
    </form>
  );
}
