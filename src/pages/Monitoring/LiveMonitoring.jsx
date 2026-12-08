import React, { useState, useEffect, useRef } from 'react';
import {
  FiEye,
  FiPlay,
  FiSquare,
  FiVideo,
  FiCheckCircle,
  FiAlertOctagon,
  FiActivity,
  FiZap,
  FiUserCheck,
  FiRefreshCw,
} from 'react-icons/fi';
import { cameraApi, sessionApi, notificationApi, zoneApi, AI_WORKER_URL } from '../../services/api.js';
import Badge from '../../components/ui/Badge';

function getSavedConfidence() {
  try {
    const saved = JSON.parse(localStorage.getItem('safeguard_settings') || '{}');
    if (saved.confidence) return Number(saved.confidence) / 100;
  } catch {
    // Ignore parse error
  }
  return 0.5;
}

const LiveMonitoring = () => {
  const [cameras, setCameras] = useState([]);
  const [selectedCamId, setSelectedCamId] = useState('');
  const [isMonitoringActive, setIsMonitoringActive] = useState(false);
  const [zoneRequiredPpe, setZoneRequiredPpe] = useState(['Hardhat', 'High-Vis Vest']);
  const [streamStats, setStreamStats] = useState({
    framesProcessed: 0,
    violationsFlagged: 0,
    activeStreams: 0,
    gpuEnabled: false,
  });
  const [logs, setLogs] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [streamError, setStreamError] = useState(false);
  const [streamKey, setStreamKey] = useState(Date.now());
  const [isStarting, setIsStarting] = useState(false);

  const activeSessionIdRef = useRef(activeSessionId);
  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  const fetchLogs = async () => {
    try {
      const notifs = await notificationApi.getAll();
      if (Array.isArray(notifs)) {
        setLogs(
          notifs.map((n, idx) => ({
            id: n.id || `log-${idx}`,
            type: n.missing_ppe ? 'unsafe' : 'safe',
            employee: n.employee_name || 'Worker',
            location: n.zone_name || 'Plant Area',
            time: n.created_at
              ? new Date(n.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })
              : 'Live',
            message: n.missing_ppe ? `Missing ${n.missing_ppe} detected` : 'PPE Verification Passed',
          }))
        );
      }
    } catch (err) {
      console.warn('Could not refresh logs:', err);
    }
  };

  const fetchWorkerMetrics = async () => {
    try {
      const [healthRes, activeRes] = await Promise.allSettled([
        fetch(`${AI_WORKER_URL}/health`).then((r) => (r.ok ? r.json() : null)),
        fetch(`${AI_WORKER_URL}/api/v1/stream/active`).then((r) => (r.ok ? r.json() : null)),
      ]);

      const health = healthRes.status === 'fulfilled' ? healthRes.value : null;
      const active = activeRes.status === 'fulfilled' ? activeRes.value : null;

      const streams = Array.isArray(active?.streams) ? active.streams : [];
      const currentStream =
        streams.find((s) => s.session_id === activeSessionIdRef.current) || streams[0];

      setStreamStats({
        framesProcessed: currentStream?.total_frames_processed ?? 0,
        violationsFlagged: currentStream?.total_violations_flagged ?? 0,
        activeStreams: health?.active_streams ?? streams.length,
        gpuEnabled: Boolean(health?.gpu_enabled),
      });
    } catch {
      // Ignore transient AI worker metric polling errors
    }
  };

  useEffect(() => {
    const initData = async () => {
      try {
        const cams = await cameraApi.getAll();
        if (Array.isArray(cams) && cams.length > 0) {
          setCameras(cams);
          setSelectedCamId(cams[0].id);
        }
        await Promise.all([fetchLogs(), fetchWorkerMetrics()]);
      } catch (err) {
        console.error('Monitoring init error:', err);
      }
    };
    initData();
  }, []);

  // Load mandatory PPE rules for selected camera's zone
  useEffect(() => {
    const cam = cameras.find((c) => c.id === selectedCamId);
    if (!cam?.zone_id) {
      setZoneRequiredPpe(['Hardhat', 'High-Vis Vest']);
      return;
    }
    zoneApi
      .getZonePpe(cam.zone_id)
      .then((reqs) => {
        const names = Array.isArray(reqs)
          ? reqs.filter((r) => r.mandatory && r.ppe_name).map((r) => r.ppe_name)
          : [];
        setZoneRequiredPpe(names.length > 0 ? names : ['Hardhat', 'High-Vis Vest']);
      })
      .catch(() => setZoneRequiredPpe(['Hardhat', 'High-Vis Vest']));
  }, [selectedCamId, cameras]);

  // Real-time polling for safety alerts and AI stream metrics
  useEffect(() => {
    if (!isMonitoringActive) return;
    fetchWorkerMetrics();
    const interval = setInterval(() => {
      fetchLogs();
      fetchWorkerMetrics();
    }, 3500);
    return () => clearInterval(interval);
  }, [isMonitoringActive]);

  const selectedCamera = cameras.find((c) => c.id === selectedCamId) || {
    name: 'Primary Camera Feed',
    ipAddress: '0',
    resolution: '1920x1080',
    rtsp_url: '0',
  };

  const getStreamUrl = () => {
    if (!isMonitoringActive) return null;
    if (activeSessionId) {
      return `${AI_WORKER_URL}/api/v1/stream/${activeSessionId}/live?t=${streamKey}`;
    }
    let sourceParam = (selectedCamera.rtsp_url || selectedCamera.ipAddress || '0').trim();
    if (sourceParam.startsWith('rtsp://http://') || sourceParam.startsWith('rtsp://https://')) {
      sourceParam = sourceParam.replace(/^rtsp:\/\//, '').replace(/:554\/live$/, '');
    } else if (/^rtsp:\/\/\d+(?::\d+)?(?:\/.*)?$/.test(sourceParam)) {
      const match = sourceParam.match(/^rtsp:\/\/(\d+)/);
      if (match) sourceParam = match[1];
    }
    const conf = getSavedConfidence();
    return `${AI_WORKER_URL}/api/v1/stream/preview?source=${encodeURIComponent(
      sourceParam
    )}&ppe=${encodeURIComponent(zoneRequiredPpe.join(','))}&confidence=${conf}&t=${streamKey}`;
  };

  useEffect(() => {
    return () => {
      const currentSid = activeSessionIdRef.current;
      if (currentSid) {
        sessionApi.stop(currentSid).catch(() => {});
      }
      sessionApi.stopAll().catch(() => {});
    };
  }, []);

  const handleCameraChange = async (newCamId) => {
    if (!newCamId || newCamId === selectedCamId || isStarting) return;

    setSelectedCamId(newCamId);
    setStreamError(false);
    setStreamKey(Date.now());

    if (isMonitoringActive) {
      setIsStarting(true);
      const prevSid = activeSessionId;
      setActiveSessionId(null);

      if (prevSid) {
        try {
          await sessionApi.stop(prevSid);
        } catch (err) {
          console.warn('Error stopping previous camera session:', err);
        }
      }

      try {
        const session = await sessionApi.start(newCamId);
        const newSid = session?.session?.id || session?.id;
        if (newSid) {
          setActiveSessionId(newSid);
        }
        setStreamKey(Date.now());
      } catch (err) {
        console.error('Failed to switch to camera session:', err);
        setStreamError(true);
      } finally {
        setIsStarting(false);
      }
    }
  };

  const handleStart = async () => {
    if (isStarting) return;
    setIsStarting(true);
    setStreamError(false);
    const key = Date.now();
    setStreamKey(key);

    try {
      if (selectedCamId) {
        const session = await sessionApi.start(selectedCamId);
        const sid = session?.session?.id || session?.id;
        if (sid) {
          setActiveSessionId(sid);
        }
      }
      setIsMonitoringActive(true);
    } catch (err) {
      console.warn('Session start notice (falling back to preview mode):', err);
      setIsMonitoringActive(true);
    } finally {
      setIsStarting(false);
    }
  };

  const handleStop = async () => {
    setIsMonitoringActive(false);
    const sid = activeSessionId;
    setActiveSessionId(null);
    setStreamError(false);

    try {
      if (sid) {
        await sessionApi.stop(sid);
      }
      await sessionApi.stopAll();
    } catch (err) {
      console.warn('Session stop error:', err);
    }
    fetchWorkerMetrics();
  };

  const streamUrl = getStreamUrl();

  return (
    <div className="live-monitoring-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <FiEye style={{ color: 'var(--primary)' }} />
            AI Live Vision Monitoring
          </h1>
          <p className="page-subtitle">Real-time YOLOv8 PPE detection stream & ArcFace worker recognition</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FiVideo style={{ color: 'var(--text-muted)' }} />
            <select
              className="form-control"
              style={{ width: '260px', fontWeight: 600 }}
              value={selectedCamId}
              onChange={(e) => handleCameraChange(e.target.value)}
              disabled={isStarting}
            >
              {cameras.length > 0 ? (
                cameras.map((cam) => (
                  <option key={cam.id} value={cam.id}>
                    {cam.name} ({cam.zone_name || 'Plant Area'})
                  </option>
                ))
              ) : (
                <option value="">Default Feed (Webcam 0)</option>
              )}
            </select>
          </div>

          {!isMonitoringActive ? (
            <button className="btn btn-success" onClick={handleStart} disabled={isStarting}>
              <FiPlay />
              <span>{isStarting ? 'Starting...' : 'Start Monitoring'}</span>
            </button>
          ) : (
            <button className="btn btn-danger" onClick={handleStop}>
              <FiSquare />
              <span>Stop Stream</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Monitoring Hero Layout */}
      <div className="monitoring-layout" style={{ marginBottom: '24px' }}>
        <div className="video-container-card">
          <div className="camera-stream-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span
                className="pulse-dot"
                style={{ background: isMonitoringActive && !streamError ? '#10B981' : '#EF4444' }}
              ></span>
              <span style={{ fontWeight: 700, fontSize: '0.95rem' }}>{selectedCamera.name}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '0.8rem' }}>
              <span>SOURCE: {selectedCamera.masked_rtsp_url || selectedCamera.rtsp_url || selectedCamera.ipAddress || '0'}</span>
              <span>FRAMES: {isMonitoringActive && !streamError ? streamStats.framesProcessed : 0}</span>
              <Badge variant={isMonitoringActive && !streamError ? 'success' : 'danger'}>
                {isMonitoringActive && !streamError ? 'AI LIVE STREAM' : 'STREAM PAUSED'}
              </Badge>
            </div>
          </div>

          <div
            style={{
              position: 'relative',
              width: '100%',
              height: 'calc(100% - 50px)',
              background: '#090D16',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {isMonitoringActive && !streamError && streamUrl ? (
              <img
                key={streamKey}
                src={streamUrl}
                alt="Live AI PPE Vision Feed"
                className="video-feed"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                }}
                onError={() => {
                  setStreamError(true);
                }}
              />
            ) : null}

            {isStarting && isMonitoringActive && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(9, 13, 22, 0.82)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '12px',
                  zIndex: 6,
                  color: '#F8FAFC',
                }}
              >
                <FiRefreshCw className="spinning" style={{ fontSize: '2rem', color: 'var(--primary)' }} />
                <span style={{ fontSize: '0.95rem', fontWeight: 600 }}>
                  Switching to {selectedCamera.name}...
                </span>
              </div>
            )}

            {!isMonitoringActive && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '14px',
                  textAlign: 'center',
                  padding: '32px',
                  zIndex: 5,
                }}
              >
                <div
                  style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '50%',
                    background: 'rgba(30, 41, 59, 0.8)',
                    border: '1px solid rgba(148, 163, 184, 0.15)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.8rem',
                    color: '#94A3B8',
                  }}
                >
                  <FiVideo />
                </div>
                <h3 style={{ fontSize: '1.3rem', color: '#F8FAFC', fontWeight: 600 }}>
                  Stream Monitoring Paused
                </h3>
                <p style={{ fontSize: '0.88rem', color: '#94A3B8', maxWidth: '400px', lineHeight: 1.5 }}>
                  The camera hardware is turned off. Click <strong>Start Monitoring</strong> above to turn on the
                  camera and begin live AI compliance detection.
                </p>
                <button
                  className="btn btn-success"
                  onClick={handleStart}
                  disabled={isStarting}
                  style={{ marginTop: '6px', gap: '8px', padding: '10px 20px' }}
                >
                  <FiPlay />
                  <span>{isStarting ? 'Starting...' : 'Start Monitoring'}</span>
                </button>
              </div>
            )}

            {streamError && isMonitoringActive && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(15, 23, 42, 0.92)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '12px',
                  padding: '24px',
                  textAlign: 'center',
                  zIndex: 10,
                }}
              >
                <FiAlertOctagon style={{ fontSize: '3rem', color: 'var(--danger)' }} />
                <h3 style={{ fontSize: '1.2rem', color: '#FFF', fontWeight: 700 }}>AI Worker Stream Offline</h3>
                <p style={{ fontSize: '0.85rem', color: '#94A3B8', maxWidth: '440px' }}>
                  Could not connect to Python AI Worker on <code>{AI_WORKER_URL}</code>. Please ensure Uvicorn is
                  running.
                </p>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setStreamError(false);
                    setStreamKey(Date.now());
                  }}
                  style={{ marginTop: '8px' }}
                >
                  <FiRefreshCw /> Retry AI Stream Connection
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Side Panel: Live Stats & Analytics */}
        <div className="monitoring-side-panel">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Stream Detection Metrics</h3>
              <FiZap style={{ color: 'var(--primary)' }} />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="panel-metric-row">
                <span
                  style={{
                    fontSize: '0.85rem',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <FiUserCheck style={{ color: 'var(--primary)' }} /> Detection Stream
                </span>
                <span style={{ fontSize: '1.2rem', fontWeight: 800 }}>
                  {isMonitoringActive ? 'Active' : 'Idle'}
                </span>
              </div>

              <div className="panel-metric-row">
                <span
                  style={{
                    fontSize: '0.85rem',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <FiCheckCircle style={{ color: 'var(--success)' }} /> Status
                </span>
                <span
                  style={{
                    fontSize: '1.2rem',
                    fontWeight: 800,
                    color: isMonitoringActive && !streamError ? 'var(--success)' : 'var(--danger)',
                  }}
                >
                  {isMonitoringActive && !streamError ? 'Online' : 'Paused'}
                </span>
              </div>

              <div className="panel-metric-row">
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Processed Frames</span>
                <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--primary)' }}>
                  {streamStats.framesProcessed} ({streamStats.violationsFlagged} flagged)
                </span>
              </div>

              <div className="panel-metric-row">
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Compute Runtime</span>
                <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>
                  {streamStats.gpuEnabled ? 'CUDA GPU' : 'ONNX CPU'} • {streamStats.activeStreams} active
                </span>
              </div>

              <div className="panel-metric-row">
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Required PPE</span>
                <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{zoneRequiredPpe.join(', ')}</span>
              </div>
            </div>
          </div>

          <div className="card">
            <h4 style={{ fontSize: '0.9rem', fontWeight: 700, marginBottom: '8px' }}>Active AI Vision Pipeline</h4>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
              Real-time spatial IoB bounding box overlay with automated violation evidence uploads.
            </p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Badge variant="info">Live MJPEG Stream</Badge>
              <Badge variant="success">Auto Anti-Spam</Badge>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Section: Real-time Alert Stream Log */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            <FiActivity style={{ color: 'var(--primary)' }} />
            Real-Time Detections & System Alert Stream
          </h3>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Live database event stream (Auto-refreshing)
          </span>
        </div>

        <div className="live-log-stream">
          {logs.length > 0 ? (
            logs.map((log) => (
              <div key={log.id} className={`live-log-item ${log.type}`}>
                {log.type === 'unsafe' ? (
                  <FiAlertOctagon style={{ color: 'var(--danger)', fontSize: '1.2rem', marginTop: '2px' }} />
                ) : (
                  <FiCheckCircle style={{ color: 'var(--success)', fontSize: '1.2rem', marginTop: '2px' }} />
                )}
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ color: '#0F172A' }}>
                      {log.employee} ({log.location})
                    </strong>
                    <span style={{ fontSize: '0.75rem', color: '#475569' }}>{log.time}</span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '2px' }}>{log.message}</div>
                </div>
              </div>
            ))
          ) : (
            <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              No system alerts in database yet. Live detections will stream here in real time.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default LiveMonitoring;
