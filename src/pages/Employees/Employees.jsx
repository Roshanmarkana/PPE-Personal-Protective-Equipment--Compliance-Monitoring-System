import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  FiUserPlus,
  FiSearch,
  FiFilter,
  FiEye,
  FiEdit2,
  FiTrash2,
  FiUsers,
  FiCheckCircle,
  FiAlertCircle,
  FiRefreshCw,
} from 'react-icons/fi';
import { employeeApi, departmentApi, resolveMediaUrl } from '../../services/api.js';
import Badge from '../../components/ui/Badge';
import Modal from '../../components/ui/Modal';

const DEFAULT_AVATAR =
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=250';

const Employees = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  const [selectedDept, setSelectedDept] = useState('All');

  // Modal & Action states
  const [viewModalData, setViewModalData] = useState(null);
  const [editModalData, setEditModalData] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const showToast = (message, type = 'success') => {
    setToastMessage({ message, type });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const loadEmployees = async () => {
    try {
      setLoading(true);
      const [empRes, deptRes] = await Promise.allSettled([
        employeeApi.getAll(),
        departmentApi.getAll(),
      ]);

      if (deptRes.status === 'fulfilled' && Array.isArray(deptRes.value)) {
        setDepartments(deptRes.value);
      }

      if (empRes.status === 'fulfilled' && Array.isArray(empRes.value)) {
        const formatted = empRes.value.map((emp) => ({
          id: emp.employee_code || emp.id,
          rawId: emp.id,
          name: emp.name,
          department: emp.department_name || emp.department || 'General',
          department_id: emp.department_id || '',
          designation: emp.designation || 'Worker',
          email: emp.email || '',
          phone: emp.phone || '',
          joiningDate:
            emp.joining_date ||
            (emp.created_at ? new Date(emp.created_at).toISOString().split('T')[0] : '—'),
          photo: resolveMediaUrl(emp.photoUrl || emp.photo_storage_path) || DEFAULT_AVATAR,
          status: emp.status || 'Active',
          registeredFace: !!emp.photo_storage_path || !!emp.hasFaceRegistered,
        }));
        setEmployees(formatted);
      }
    } catch (err) {
      console.error('Error loading employees from Supabase:', err);
      showToast('Could not load employees from database', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) {
      setSearchTerm(q);
      setCurrentPage(1);
    }
  }, [searchParams]);

  useEffect(() => {
    loadEmployees();
  }, []);

  // Filtered employees
  const filteredEmployees = employees.filter((emp) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      emp.name.toLowerCase().includes(q) ||
      emp.id.toLowerCase().includes(q) ||
      emp.designation.toLowerCase().includes(q);
    const matchesDept = selectedDept === 'All' || emp.department === selectedDept;
    return matchesSearch && matchesDept;
  });

  const totalPages = Math.ceil(filteredEmployees.length / itemsPerPage);
  const paginatedEmployees = filteredEmployees.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const deptOptions = Array.from(
    new Set([
      ...departments.map((d) => d.name),
      ...employees.map((e) => e.department).filter((d) => d && d !== 'General'),
    ])
  );

  const handleDelete = async () => {
    if (!deleteTarget) return;

    const idToDelete = deleteTarget.rawId || deleteTarget.id;
    setIsDeleting(true);

    try {
      await employeeApi.delete(idToDelete);
      setEmployees((prev) => prev.filter((e) => e.rawId !== idToDelete && e.id !== idToDelete));
      showToast(`Employee "${deleteTarget.name}" was successfully removed.`);
      setDeleteTarget(null);
      loadEmployees();
    } catch (err) {
      console.error('Error deleting employee:', err);
      showToast(err.message || 'Failed to delete employee from database.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleEditSave = async (e) => {
    e.preventDefault();
    if (!editModalData?.rawId) return;

    setIsSaving(true);
    try {
      const selectedDeptObj = departments.find((d) => d.id === editModalData.department_id);
      await employeeApi.update(editModalData.rawId, {
        name: editModalData.name.trim(),
        designation: editModalData.designation?.trim() || 'Worker',
        department_id: editModalData.department_id || null,
        department_name: selectedDeptObj ? selectedDeptObj.name : editModalData.department,
        email: editModalData.email?.trim() || '',
        phone: editModalData.phone?.trim() || '',
        status: editModalData.status || 'Active',
      });
      showToast('Employee details updated successfully.');
      setEditModalData(null);
      await loadEmployees();
    } catch (err) {
      console.error('Error updating employee:', err);
      showToast(err.message || 'Failed to update employee.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="employees-page">
      {toastMessage && (
        <div
          className={`toast ${toastMessage.type === 'error' ? 'toast-error' : 'toast-success'}`}
          style={{
            position: 'fixed',
            top: '90px',
            right: '32px',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            boxShadow: 'var(--shadow-xl)',
          }}
        >
          {toastMessage.type === 'error' ? (
            <FiAlertCircle style={{ fontSize: '1.4rem', color: '#EF4444' }} />
          ) : (
            <FiCheckCircle style={{ fontSize: '1.4rem', color: '#10B981' }} />
          )}
          <div>
            <strong>{toastMessage.type === 'error' ? 'Operation Failed' : 'Success'}</strong>
            <div style={{ fontSize: '0.85rem' }}>{toastMessage.message}</div>
          </div>
        </div>
      )}

      <div className="page-header">
        <div>
          <h1 className="page-title">
            <FiUsers style={{ color: 'var(--primary)' }} />
            Employee Management
          </h1>
          <p className="page-subtitle">Directory of registered personnel from Supabase database</p>
        </div>

        <div style={{ display: 'flex', gap: '12px' }}>
          <button className="btn btn-outline" onClick={loadEmployees} disabled={loading}>
            <FiRefreshCw className={loading ? 'spinning' : ''} />
            <span>Refresh</span>
          </button>
          <button className="btn btn-primary" onClick={() => navigate('/register-employee')}>
            <FiUserPlus />
            <span>Register Employee</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar Card */}
      <div className="card" style={{ marginBottom: '24px', padding: '16px 20px' }}>
        <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="input-with-icon" style={{ flex: 1, minWidth: '240px' }}>
            <FiSearch className="input-icon" />
            <input
              type="text"
              className="form-control"
              placeholder="Search by worker name, designation, or employee ID..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FiFilter style={{ color: 'var(--text-muted)' }} />
            <select
              className="form-control"
              style={{ width: '200px' }}
              value={selectedDept}
              onChange={(e) => {
                setSelectedDept(e.target.value);
                setCurrentPage(1);
              }}
            >
              <option value="All">All Departments</option>
              {deptOptions.map((deptName) => (
                <option key={deptName} value={deptName}>
                  {deptName}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Employees Table */}
      <div className="table-responsive">
        <table className="custom-table">
          <thead>
            <tr>
              <th>Employee ID</th>
              <th>Photo</th>
              <th>Full Name</th>
              <th>Department</th>
              <th>Designation</th>
              <th>Joining Date</th>
              <th>Face Registered</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {paginatedEmployees.length > 0 ? (
              paginatedEmployees.map((emp) => (
                <tr key={emp.rawId || emp.id}>
                  <td style={{ fontWeight: 700, color: 'var(--primary)' }}>{emp.id}</td>
                  <td>
                    <img src={emp.photo} alt={emp.name} className="user-avatar" />
                  </td>
                  <td style={{ fontWeight: 600 }}>{emp.name}</td>
                  <td>{emp.department}</td>
                  <td>{emp.designation}</td>
                  <td style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{emp.joiningDate}</td>
                  <td>
                    {emp.registeredFace ? (
                      <span
                        style={{
                          color: 'var(--success)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.8rem',
                          fontWeight: 600,
                        }}
                      >
                        <FiCheckCircle /> Yes
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>Pending</span>
                    )}
                  </td>
                  <td>
                    <Badge variant={emp.status === 'Active' ? 'success' : 'secondary'}>
                      {emp.status}
                    </Badge>
                  </td>
                  <td>
                    <div className="table-actions">
                      <button
                        className="btn-icon btn-outline"
                        title="View Details"
                        onClick={() => setViewModalData(emp)}
                      >
                        <FiEye style={{ color: 'var(--primary)' }} />
                      </button>
                      <button
                        className="btn-icon btn-outline"
                        title="Edit Worker"
                        onClick={() => setEditModalData({ ...emp })}
                      >
                        <FiEdit2 style={{ color: 'var(--warning)' }} />
                      </button>
                      <button
                        className="btn-icon btn-outline"
                        title="Delete Worker"
                        onClick={() => setDeleteTarget(emp)}
                      >
                        <FiTrash2 style={{ color: 'var(--danger)' }} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan="9" style={{ textAlign: 'center', padding: '36px', color: 'var(--text-muted)' }}>
                  {loading
                    ? 'Loading employees from database...'
                    : 'No employees found. Click "+ Register Employee" above to add your first worker!'}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {/* Pagination Controls */}
        {filteredEmployees.length > 0 && (
          <div className="pagination-container">
            <div className="pagination-info">
              Showing {(currentPage - 1) * itemsPerPage + 1} to{' '}
              {Math.min(currentPage * itemsPerPage, filteredEmployees.length)} of {filteredEmployees.length}{' '}
              employees
            </div>
            <div className="pagination-controls">
              <button
                className="page-btn"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => p - 1)}
              >
                &lt;
              </button>
              {Array.from({ length: totalPages }, (_, i) => (
                <button
                  key={i + 1}
                  className={`page-btn ${currentPage === i + 1 ? 'active' : ''}`}
                  onClick={() => setCurrentPage(i + 1)}
                >
                  {i + 1}
                </button>
              ))}
              <button
                className="page-btn"
                disabled={currentPage === totalPages || totalPages === 0}
                onClick={() => setCurrentPage((p) => p + 1)}
              >
                &gt;
              </button>
            </div>
          </div>
        )}
      </div>

      {/* VIEW MODAL */}
      <Modal
        isOpen={!!viewModalData}
        onClose={() => setViewModalData(null)}
        title="Employee Profile Details"
        footer={
          <button className="btn btn-secondary" onClick={() => setViewModalData(null)}>
            Close
          </button>
        }
      >
        {viewModalData && (
          <div style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
            <img
              src={viewModalData.photo}
              alt={viewModalData.name}
              style={{
                width: '100px',
                height: '100px',
                borderRadius: '50%',
                objectFit: 'cover',
                border: '3px solid var(--primary)',
              }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <h3 style={{ fontSize: '1.2rem', fontWeight: 700 }}>{viewModalData.name}</h3>
              <div style={{ fontSize: '0.85rem', color: 'var(--primary)', fontWeight: 600 }}>
                {viewModalData.id} • {viewModalData.designation}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Dept: {viewModalData.department}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Email: {viewModalData.email || '—'}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Phone: {viewModalData.phone || '—'}
              </div>
              <div style={{ marginTop: '6px' }}>
                <Badge variant={viewModalData.status === 'Active' ? 'success' : 'secondary'}>
                  {viewModalData.status}
                </Badge>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* EDIT MODAL */}
      <Modal
        isOpen={!!editModalData}
        onClose={() => !isSaving && setEditModalData(null)}
        title="Edit Employee Information"
        footer={
          <>
            <button
              className="btn btn-secondary"
              onClick={() => setEditModalData(null)}
              disabled={isSaving}
            >
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={handleEditSave}
              disabled={isSaving}
            >
              {isSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        {editModalData && (
          <form onSubmit={handleEditSave}>
            <div className="form-group">
              <label className="form-label">Full Name *</label>
              <input
                type="text"
                className="form-control"
                value={editModalData.name}
                onChange={(e) => setEditModalData({ ...editModalData, name: e.target.value })}
                required
              />
            </div>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Designation</label>
                <input
                  type="text"
                  className="form-control"
                  value={editModalData.designation}
                  onChange={(e) => setEditModalData({ ...editModalData, designation: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Status</label>
                <select
                  className="form-control"
                  value={editModalData.status}
                  onChange={(e) => setEditModalData({ ...editModalData, status: e.target.value })}
                >
                  <option value="Active">Active</option>
                  <option value="On Leave">On Leave</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
            </div>
            {departments.length > 0 && (
              <div className="form-group">
                <label className="form-label">Department</label>
                <select
                  className="form-control"
                  value={editModalData.department_id}
                  onChange={(e) => setEditModalData({ ...editModalData, department_id: e.target.value })}
                >
                  <option value="">Unassigned</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Email</label>
                <input
                  type="email"
                  className="form-control"
                  placeholder="name@company.com"
                  value={editModalData.email}
                  onChange={(e) => setEditModalData({ ...editModalData, email: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Phone</label>
                <input
                  type="tel"
                  className="form-control"
                  placeholder="+1 (555) 000-0000"
                  value={editModalData.phone}
                  onChange={(e) => setEditModalData({ ...editModalData, phone: e.target.value })}
                />
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* DELETE CONFIRMATION MODAL */}
      <Modal
        isOpen={!!deleteTarget}
        onClose={() => !isDeleting && setDeleteTarget(null)}
        title="Confirm Deletion"
        footer={
          <>
            <button
              className="btn btn-secondary"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
            >
              Cancel
            </button>
            <button className="btn btn-danger" onClick={handleDelete} disabled={isDeleting}>
              {isDeleting ? 'Deleting...' : 'Delete Employee'}
            </button>
          </>
        }
      >
        {deleteTarget && (
          <div>
            <p style={{ marginBottom: '12px' }}>
              Are you sure you want to delete employee <strong>{deleteTarget.name}</strong> (
              <code>{deleteTarget.id}</code>)?
            </p>
            <p style={{ fontSize: '0.85rem', color: '#EF4444' }}>
              This will remove the employee record, biometric face embeddings, and related data permanently.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default Employees;
