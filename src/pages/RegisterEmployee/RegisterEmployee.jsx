import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiUserPlus,
  FiCamera,
  FiRefreshCw,
  FiCheckCircle,
  FiAlertCircle,
  FiSave,
  FiArrowLeft,
  FiUser,
  FiUploadCloud,
} from 'react-icons/fi';
import { employeeApi, departmentApi, zoneApi } from '../../services/api.js';

const RegisterEmployee = () => {
  const navigate = useNavigate();

  const [departmentsList, setDepartmentsList] = useState([]);
  const [zonesList, setZonesList] = useState([]);

  const [formData, setFormData] = useState({
    employeeId: `EMP-${Math.floor(1000 + Math.random() * 9000)}`,
    name: '',
    departmentId: '',
    department: 'Assembly Line A',
    zoneId: '',
    designation: '',
    email: '',
    phone: '',
    joiningDate: new Date().toISOString().split('T')[0],
  });

  useEffect(() => {
    const loadMaster = async () => {
      try {
        const [deptRes, zoneRes] = await Promise.allSettled([
          departmentApi.getAll(),
          zoneApi.getAll(),
        ]);
        if (deptRes.status === 'fulfilled' && Array.isArray(deptRes.value) && deptRes.value.length > 0) {
          setDepartmentsList(deptRes.value);
          setFormData((prev) => ({
            ...prev,
            departmentId: deptRes.value[0].id,
            department: deptRes.value[0].name,
          }));
        }
        if (zoneRes.status === 'fulfilled' && Array.isArray(zoneRes.value)) {
          setZonesList(zoneRes.value);
        }
      } catch (e) {
        console.warn('Could not load master departments/zones:', e);
      }
    };
    loadMaster();
  }, []);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);

  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [capturedImage, setCapturedImage] = useState(null);
  const [faceRegistered, setFaceRegistered] = useState(false);
  const [toast, setToast] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showToast = (title, message, type = 'success') => {
    setToast({ title, message, type });
    setTimeout(() => setToast(null), 4500);
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    if (name === 'departmentId') {
      const selected = departmentsList.find((d) => d.id === value);
      setFormData((prev) => ({
        ...prev,
        departmentId: value,
        department: selected ? selected.name : prev.department,
      }));
      return;
    }
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const startCamera = async () => {
    try {
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera access (getUserMedia) is not supported in this browser.');
      }

      stopCamera();

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch((e) => console.warn('Video play error:', e));
      }
      setIsCameraActive(true);
    } catch (err) {
      console.error('Webcam initialization failed:', err);
      setCameraError(err.message || 'Unable to access camera. Please check permissions.');
      setIsCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  };

  useEffect(() => {
    if (!capturedImage) {
      startCamera();
    }
    return () => {
      stopCamera();
    };
  }, [capturedImage]);

  const handleCapture = () => {
    if (!videoRef.current || !isCameraActive) {
      setCameraError('Camera is not active. Please click Retry Camera Access or upload a photo.');
      return;
    }

    setIsCapturing(true);

    setTimeout(() => {
      try {
        const video = videoRef.current;
        const canvas = canvasRef.current || document.createElement('canvas');
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;

        const ctx = canvas.getContext('2d');
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        setCapturedImage(dataUrl);
        setFaceRegistered(true);
        stopCamera();
      } catch (err) {
        console.error('Frame capture error:', err);
        setCameraError('Failed to capture frame from webcam.');
      } finally {
        setIsCapturing(false);
      }
    }, 350);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      setCapturedImage(event.target.result);
      setFaceRegistered(true);
      stopCamera();
    };
    reader.readAsDataURL(file);
  };

  const handleRetake = () => {
    setCapturedImage(null);
    setFaceRegistered(false);
    startCamera();
  };

  const handleSaveFace = () => {
    if (!capturedImage) {
      showToast('No Photo Captured', 'Please capture or upload a clear face photo first.', 'error');
      return;
    }
    setFaceRegistered(true);
    showToast('Photo Ready', `Biometric photo staged for ${formData.employeeId}`, 'success');
  };

  const handleSubmitAll = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const created = await employeeApi.create({
        employee_code: formData.employeeId.trim(),
        name: formData.name.trim(),
        designation: formData.designation.trim() || 'Worker',
        department_id: formData.departmentId || null,
        department_name: formData.department,
        zone_id: formData.zoneId || null,
        joining_date: formData.joiningDate || undefined,
        email: formData.email.trim() || '',
        phone: formData.phone.trim() || '',
        status: 'Active',
      });

      let faceMessage = 'Worker profile saved.';
      if (capturedImage && created?.id) {
        const faceRes = await employeeApi.enrollFace(created.id, capturedImage);
        if (faceRes?.faceDetected === false) {
          showToast(
            'Employee Saved (No Face Detected)',
            faceRes.message || 'No clear face was detected in the photo. You can re-upload a frontal photo.',
            'error'
          );
          setTimeout(() => navigate('/employees'), 1800);
          return;
        }
        faceMessage = faceRes?.message || 'AI facial embedding registered successfully.';
      }

      showToast('Employee Registered', faceMessage, 'success');
      setTimeout(() => {
        navigate('/employees');
      }, 1200);
    } catch (err) {
      console.error('Employee registration failed:', err);
      showToast('Registration Failed', err.message || 'Could not save employee to database.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="register-employee-page">
      <div className="page-header">
        <div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => navigate('/employees')}
            style={{ marginBottom: '8px' }}
          >
            <FiArrowLeft /> Back to Directory
          </button>
          <h1 className="page-title">
            <FiUserPlus style={{ color: 'var(--primary)' }} />
            Biometric Employee Registration
          </h1>
          <p className="page-subtitle">Register new workforce member and capture AI facial embedding profile</p>
        </div>
      </div>

      {toast && (
        <div
          className={`toast ${toast.type === 'error' ? 'toast-error' : 'toast-success'}`}
          style={{ position: 'fixed', top: '90px', right: '32px', zIndex: 1000 }}
        >
          {toast.type === 'error' ? (
            <FiAlertCircle style={{ fontSize: '1.4rem', color: '#EF4444' }} />
          ) : (
            <FiCheckCircle style={{ fontSize: '1.4rem', color: '#10B981' }} />
          )}
          <div>
            <strong>{toast.title}</strong>
            <div style={{ fontSize: '0.8rem' }}>{toast.message}</div>
          </div>
        </div>
      )}

      <canvas ref={canvasRef} style={{ display: 'none' }} />

      <form onSubmit={handleSubmitAll}>
        <div className="register-container">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <FiUser style={{ color: 'var(--primary)' }} />
                1. Employee Personnel Details
              </h3>
            </div>

            <div className="form-group">
              <label className="form-label">Employee ID (System Generated)</label>
              <input
                type="text"
                name="employeeId"
                className="form-control"
                value={formData.employeeId}
                onChange={handleInputChange}
                required
                style={{ fontWeight: 700, color: 'var(--primary)' }}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Full Name *</label>
              <input
                type="text"
                name="name"
                className="form-control"
                placeholder="e.g. Marcus Vance"
                value={formData.name}
                onChange={handleInputChange}
                required
              />
            </div>

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Department *</label>
                {departmentsList.length > 0 ? (
                  <select
                    name="departmentId"
                    className="form-control"
                    value={formData.departmentId}
                    onChange={handleInputChange}
                  >
                    {departmentsList.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    name="department"
                    className="form-control"
                    value={formData.department}
                    onChange={handleInputChange}
                  >
                    <option value="Assembly Line A">Assembly Line A</option>
                    <option value="Fabrication Yard">Fabrication Yard</option>
                    <option value="Warehouse 4">Warehouse 4</option>
                    <option value="Chemical Processing">Chemical Processing</option>
                    <option value="Maintenance B">Maintenance B</option>
                    <option value="Heavy Machining">Heavy Machining</option>
                  </select>
                )}
              </div>

              <div className="form-group">
                <label className="form-label">Designation *</label>
                <input
                  type="text"
                  name="designation"
                  className="form-control"
                  placeholder="e.g. Senior Operator"
                  value={formData.designation}
                  onChange={handleInputChange}
                  required
                />
              </div>
            </div>

            {zonesList.length > 0 && (
              <div className="form-group">
                <label className="form-label">Primary Assigned Plant Zone (Optional)</label>
                <select
                  name="zoneId"
                  className="form-control"
                  value={formData.zoneId}
                  onChange={handleInputChange}
                >
                  <option value="">General Facility Access</option>
                  {zonesList.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} ({z.department_name || 'General'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Official Email</label>
                <input
                  type="email"
                  name="email"
                  className="form-control"
                  placeholder="m.vance@factory.com"
                  value={formData.email}
                  onChange={handleInputChange}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Phone Number</label>
                <input
                  type="tel"
                  name="phone"
                  className="form-control"
                  placeholder="+1 (555) 000-0000"
                  value={formData.phone}
                  onChange={handleInputChange}
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Joining Date</label>
              <input
                type="date"
                name="joiningDate"
                className="form-control"
                value={formData.joiningDate}
                onChange={handleInputChange}
              />
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <FiCamera style={{ color: 'var(--primary)' }} />
                2. AI Face Capture Studio
              </h3>
              {faceRegistered && (
                <span className="badge badge-success">
                  <FiCheckCircle /> Captured
                </span>
              )}
            </div>

            <div className="camera-preview-box">
              {capturedImage ? (
                <img src={capturedImage} alt="Captured Face" className="captured-face-preview" />
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="live-camera-video"
                    style={{ display: isCameraActive ? 'block' : 'none' }}
                  />

                  <div className={`face-target-ring ${isCapturing ? 'scanning' : ''}`}>
                    {isCapturing && <div className="face-scan-line"></div>}
                  </div>

                  {!isCameraActive && (
                    <div className="camera-placeholder-text" style={{ padding: '20px', textAlign: 'center' }}>
                      <FiCamera style={{ fontSize: '3rem', opacity: 0.5 }} />
                      <span style={{ fontWeight: 600 }}>
                        {cameraError ? 'Camera Unavailable' : 'Initializing Webcam...'}
                      </span>
                      {cameraError && (
                        <p style={{ fontSize: '0.75rem', color: '#F87171', maxWidth: '300px', margin: '4px 0' }}>
                          {cameraError}
                        </p>
                      )}
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={startCamera}
                        style={{ marginTop: '8px' }}
                      >
                        <FiRefreshCw /> Retry Camera Access
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            <div style={{ marginTop: '20px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              {!capturedImage ? (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    onClick={handleCapture}
                    disabled={isCapturing || !isCameraActive}
                  >
                    <FiCamera />
                    <span>{isCapturing ? 'Snapping...' : 'Capture Face'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => fileInputRef.current?.click()}
                    title="Upload image from computer"
                  >
                    <FiUploadCloud />
                    <span>Upload Photo</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handleFileUpload}
                  />
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-outline" onClick={handleRetake}>
                    <FiRefreshCw />
                    <span>Retake Photo</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-success"
                    style={{ flex: 1 }}
                    onClick={handleSaveFace}
                  >
                    <FiSave />
                    <span>{faceRegistered ? 'Face Ready' : 'Confirm Face'}</span>
                  </button>
                </>
              )}
            </div>

            {faceRegistered && (
              <div
                style={{
                  marginTop: '16px',
                  padding: '12px 16px',
                  background: 'var(--success-bg)',
                  border: '1px solid var(--success-border)',
                  borderRadius: 'var(--border-radius-sm)',
                  color: '#047857',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <FiCheckCircle style={{ fontSize: '1.2rem' }} />
                <span>Biometric photo ready for AI facial recognition sync!</span>
              </div>
            )}

            <div style={{ marginTop: '24px', paddingTop: '16px', borderTop: '1px solid var(--border-light)' }}>
              <button
                type="submit"
                className="btn btn-primary btn-lg"
                style={{ width: '100%' }}
                disabled={isSubmitting}
              >
                <span>{isSubmitting ? 'Saving to Database...' : 'Save Complete Worker Profile'}</span>
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};

export default RegisterEmployee;
