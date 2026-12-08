import React, { useState } from 'react';
import {
  FiSettings,
  FiSliders,
  FiMoon,
  FiSun,
  FiBell,
  FiInfo,
  FiSave,
  FiCheckCircle,
} from 'react-icons/fi';
import Badge from '../../components/ui/Badge';

const SETTINGS_STORAGE_KEY = 'safeguard_settings';

function loadSavedSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore parse error
  }
  return {};
}

const Settings = () => {
  const initial = loadSavedSettings();
  const [companyName, setCompanyName] = useState(initial.companyName || 'Acme Heavy Industries');
  const [systemName, setSystemName] = useState(initial.systemName || 'Safeguard PPE AI Console');
  const [confidence, setConfidence] = useState(initial.confidence ?? 60);
  const [isDarkMode, setIsDarkMode] = useState(Boolean(initial.isDarkMode));
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    initial.notificationsEnabled !== undefined ? Boolean(initial.notificationsEnabled) : true
  );
  const [showSavedToast, setShowSavedToast] = useState(false);

  const persistSettings = (nextValues) => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(nextValues));
    } catch {
      // Ignore storage quota errors
    }
  };

  const toggleTheme = () => {
    const newTheme = !isDarkMode;
    setIsDarkMode(newTheme);
    document.documentElement.setAttribute('data-theme', newTheme ? 'dark' : 'light');
    persistSettings({
      companyName,
      systemName,
      confidence: Number(confidence),
      isDarkMode: newTheme,
      notificationsEnabled,
    });
  };

  const handleSave = (e) => {
    e.preventDefault();
    persistSettings({
      companyName,
      systemName,
      confidence: Number(confidence),
      isDarkMode,
      notificationsEnabled,
    });
    setShowSavedToast(true);
    setTimeout(() => setShowSavedToast(false), 3500);
  };

  return (
    <div className="settings-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <FiSettings style={{ color: 'var(--primary)' }} />
            System Preferences & AI Parameters
          </h1>
          <p className="page-subtitle">Configure AI model sensitivity thresholds, display parameters & system alerts</p>
        </div>
      </div>

      {showSavedToast && (
        <div className="toast toast-success" style={{ position: 'fixed', bottom: '24px', right: '24px', zIndex: 1000 }}>
          <FiCheckCircle style={{ fontSize: '1.3rem' }} />
          <span>System Settings Saved Successfully!</span>
        </div>
      )}

      <form onSubmit={handleSave}>
        <div className="grid-2" style={{ marginBottom: '24px' }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">General Enterprise Information</h3>
            </div>

            <div className="form-group">
              <label className="form-label">Company / Facility Name</label>
              <input
                type="text"
                className="form-control"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">System Platform Designation</label>
              <input
                type="text"
                className="form-control"
                value={systemName}
                onChange={(e) => setSystemName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <FiSliders style={{ color: 'var(--primary)' }} />
                AI Model Detection Confidence Threshold
              </h3>
              <Badge variant="info">{confidence}% Confidence</Badge>
            </div>

            <div style={{ padding: '12px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '0.85rem', fontWeight: 600 }}>
                <span>Strictness Level: {Number(confidence) >= 75 ? 'High (Fewer False Positives)' : 'Balanced'}</span>
                <span style={{ color: 'var(--primary)' }}>{confidence}%</span>
              </div>
              <input
                type="range"
                min="30"
                max="95"
                value={confidence}
                onChange={(e) => setConfidence(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--primary)', cursor: 'pointer' }}
              />
              <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '8px' }}>
                Minimum confidence score applied to preview streams and AI PPE bounding box validation on Hardhat, Vest, and Mask.
              </p>
            </div>
          </div>
        </div>

        <div className="grid-2" style={{ marginBottom: '28px' }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Interface Visual Theme</h3>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                {isDarkMode ? <FiMoon style={{ fontSize: '1.4rem', color: 'var(--primary)' }} /> : <FiSun style={{ fontSize: '1.4rem', color: 'var(--warning)' }} />}
                <div>
                  <div style={{ fontWeight: 600 }}>{isDarkMode ? 'Dark Industrial Theme' : 'Light Executive Theme'}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Toggle visual display contrast palette</div>
                </div>
              </div>

              <label className="toggle-switch">
                <input
                  type="checkbox"
                  checked={isDarkMode}
                  onChange={toggleTheme}
                />
                <span className="slider-round"></span>
              </label>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <FiBell style={{ color: 'var(--primary)' }} />
                Real-Time Alert Preferences
              </h3>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0' }}>
              <div>
                <div style={{ fontWeight: 600 }}>Safety Violation Dashboard Alerts</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Display high-priority alert banners on unsafe worker detection</div>
              </div>

              <label className="toggle-switch">
                <input
                  type="checkbox"
                  checked={notificationsEnabled}
                  onChange={(e) => setNotificationsEnabled(e.target.checked)}
                />
                <span className="slider-round"></span>
              </label>
            </div>
          </div>
        </div>

        <div className="card" style={{ marginBottom: '28px' }}>
          <div className="card-header">
            <h3 className="card-title">
              <FiInfo style={{ color: 'var(--primary)' }} />
              About Safeguard AI System
            </h3>
          </div>

          <div className="grid-3" style={{ fontSize: '0.88rem' }}>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Application Version</span>
              <div style={{ fontWeight: 700, marginTop: '2px' }}>v2.4.0 (Full-Stack Enterprise)</div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>AI Inference Engine</span>
              <div style={{ fontWeight: 700, marginTop: '2px' }}>YOLOv8 PPE + InsightFace ArcFace + ByteTrack</div>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Backend & Database</span>
              <div style={{ fontWeight: 700, marginTop: '2px', color: 'var(--success)' }}>Fastify + Drizzle ORM + Supabase pgvector</div>
            </div>
          </div>
        </div>

        <button type="submit" className="btn btn-primary btn-lg" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FiSave />
          <span>Save System Settings</span>
        </button>
      </form>
    </div>
  );
};

export default Settings;
