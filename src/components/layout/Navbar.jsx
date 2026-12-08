import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiSearch, FiBell, FiMenu } from 'react-icons/fi';
import { notificationApi, getStoredUser, AI_WORKER_URL } from '../../services/api.js';

const Navbar = ({ isMobileOpen, setIsMobileOpen }) => {
  const navigate = useNavigate();
  const [showNotifications, setShowNotifications] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [aiHealthy, setAiHealthy] = useState(true);

  const user = getStoredUser();
  const displayName = user?.name || 'System Admin';
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || 'SA';

  const fetchAlerts = async () => {
    try {
      const data = await notificationApi.getAll();
      if (Array.isArray(data)) {
        const unread = data.filter((n) => n.status !== 'read');
        const formatted = unread.map((n, idx) => ({
          id: n.id || `ALT-${idx + 1}`,
          time: n.created_at
            ? new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'Live',
          type: n.missing_ppe ? 'unsafe' : 'safe',
          employee: n.employee_name || 'Worker',
          location: n.zone_name || 'Facility',
          message: n.missing_ppe ? `Missing ${n.missing_ppe} detected` : 'Safety check completed',
        }));
        setAlerts(formatted);
      }
    } catch (err) {
      console.error('Error fetching alerts:', err);
    }
  };

  useEffect(() => {
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 8000);

    const checkAiHealth = async () => {
      try {
        const res = await fetch(`${AI_WORKER_URL}/health`, { method: 'GET' });
        setAiHealthy(res.ok);
      } catch {
        setAiHealthy(false);
      }
    };
    checkAiHealth();
    const healthTimer = setInterval(checkAiHealth, 15000);

    return () => {
      clearInterval(interval);
      clearInterval(healthTimer);
    };
  }, []);

  const handleClearAll = async () => {
    try {
      await notificationApi.markAllRead();
      setAlerts([]);
    } catch (err) {
      console.error('Failed to mark notifications read:', err);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    if (q.toLowerCase().includes('cam')) {
      navigate(`/cameras?search=${encodeURIComponent(q)}`);
    } else if (q.toLowerCase().includes('vio') || q.toLowerCase().includes('helmet') || q.toLowerCase().includes('vest')) {
      navigate(`/violations?search=${encodeURIComponent(q)}`);
    } else {
      navigate(`/employees?search=${encodeURIComponent(q)}`);
    }
    setSearchQuery('');
  };

  return (
    <header className="navbar">
      <div className="navbar-left">
        <button
          className="mobile-toggle"
          onClick={() => setIsMobileOpen(!isMobileOpen)}
          aria-label="Toggle menu"
        >
          <FiMenu />
        </button>

        <div
          className="system-badge"
          style={
            aiHealthy
              ? undefined
              : { background: 'var(--warning-bg)', borderColor: 'var(--warning-border)', color: '#B45309' }
          }
        >
          <span
            className="pulse-dot"
            style={aiHealthy ? undefined : { backgroundColor: '#F59E0B', boxShadow: 'none', animation: 'none' }}
          ></span>
          <span>{aiHealthy ? 'AI Engine Active' : 'AI Worker Offline'}</span>
        </div>
      </div>

      <div className="navbar-right">
        <form className="navbar-search" onSubmit={handleSearchSubmit}>
          <FiSearch className="search-icon" />
          <input
            type="text"
            placeholder="Search worker, camera, or alert..."
            className="form-control"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </form>

        <div className="icon-btn-badge">
          <button
            className="btn-icon btn-outline"
            onClick={() => setShowNotifications(!showNotifications)}
            title="Notifications"
          >
            <FiBell />
          </button>
          {alerts.length > 0 && (
            <span className="badge-count">{alerts.length > 9 ? '9+' : alerts.length}</span>
          )}

          {showNotifications && (
            <div
              className="card"
              style={{
                position: 'absolute',
                top: '50px',
                right: '0',
                width: '320px',
                zIndex: 100,
                padding: '16px',
                boxShadow: 'var(--shadow-xl)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px', fontWeight: 600 }}>
                <span>Recent System Alerts</span>
                {alerts.length > 0 && (
                  <span
                    style={{ fontSize: '0.75rem', color: 'var(--primary)', cursor: 'pointer' }}
                    onClick={handleClearAll}
                  >
                    Mark all read
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '240px', overflowY: 'auto' }}>
                {alerts.length > 0 ? (
                  alerts.map((alert) => (
                    <div
                      key={alert.id}
                      style={{
                        padding: '8px 12px',
                        borderRadius: 'var(--border-radius-sm)',
                        background: alert.type === 'unsafe' ? 'var(--danger-bg)' : 'var(--success-bg)',
                        fontSize: '0.8rem',
                        borderLeft: `3px solid ${alert.type === 'unsafe' ? 'var(--danger)' : 'var(--success)'}`,
                      }}
                    >
                      <div style={{ fontWeight: 600, color: '#0F172A' }}>{alert.message}</div>
                      <div style={{ fontSize: '0.7rem', color: '#475569', marginTop: '2px' }}>
                        {alert.employee} • {alert.time} • {alert.location}
                      </div>
                    </div>
                  ))
                ) : (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0' }}>
                    No unread notifications in database.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="admin-profile" onClick={() => navigate('/settings')}>
          <div className="admin-avatar">{initials}</div>
          <div className="admin-details">
            <span className="admin-name">{displayName}</span>
            <span className="admin-role">{user?.email || 'Safety Administrator'}</span>
          </div>
        </div>
      </div>
    </header>
  );
};

export default Navbar;
