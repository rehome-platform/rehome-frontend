import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext.jsx';
import Header from '../../../components/header.jsx';
import Badge from '../../../components/common/Badge.jsx';
import { Button, ConfirmDialog } from '../../../components/common/index.js';
import authService from '../services/auth.service.js';
import { validatePhone, validatePassword, validateConfirmPassword } from '../../../utils/validators.js';
import { getRoleLabel } from '../../../constants/roleLabels.js';
import '../styles/profile-password.css';

/**
 * Trang Hồ Sơ Cá Nhân & Quản Trị Tài Khoản Nhân Sự
 * Phase 1 — Auth & Hồ sơ (F-008: Đổi mật khẩu, F-009: Xem hồ sơ, F-010: Cập nhật hồ sơ)
 * Dành cho Admin & Moderator nội bộ trên Web
 * Kết nối hoàn toàn với Backend API thật tại https://rehomeplat-ghhhctfsa5cggacf.japaneast-01.azurewebsites.net
 */
export default function ProfilePage() {
  const { user, updateProfile, changePassword, logout, loggingOut } = useAuth();
  const [searchParams] = useSearchParams();
  const resolveTab = (val) => (['profile', 'security', 'sessions'].includes(val) ? val : 'profile');

  // Tab: 'profile' | 'security' | 'sessions'
  const [activeTab, setActiveTab] = useState(() => resolveTab(searchParams.get('tab')));
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab && ['profile', 'security', 'sessions'].includes(paramTab)) {
      setActiveTab(paramTab);
    }
  }, [searchParams]);

  // Profile Form state
  const initialProfile = profileFormValues(user);
  const [name, setName] = useState(initialProfile.name);
  const [phone, setPhone] = useState(initialProfile.phone);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState('');
  const [profileErrorMsg, setProfileErrorMsg] = useState('');

  // Password Form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [isChangingPass, setIsChangingPass] = useState(false);
  const [passSuccessMsg, setPassSuccessMsg] = useState('');
  const [passErrorMsg, setPassErrorMsg] = useState('');
  const passwordRequestPending = useRef(false);
  const passwordFormMounted = useRef(true);

  useEffect(() => {
    passwordFormMounted.current = true;
    return () => { passwordFormMounted.current = false; };
  }, []);

  // Đồng bộ form khi user thay đổi
  useEffect(() => {
    if (user) {
      const values = profileFormValues(user);
      setName(values.name);
      setPhone(values.phone);
    }
  }, [user]);

  // Tải thông tin hồ sơ mới nhất từ backend API
  useEffect(() => {
    let isMounted = true;
    const fetchLatestProfile = async () => {
      setIsLoadingProfile(true);
      try {
        const freshUser = await authService.getCurrentUser();
        if (isMounted && freshUser) {
          const values = profileFormValues(freshUser);
          setName(values.name);
          setPhone(values.phone);
        }
      } catch (err) {
        console.warn('Lỗi khi tải hồ sơ từ backend:', err);
      } finally {
        if (isMounted) setIsLoadingProfile(false);
      }
    };

    fetchLatestProfile();
    return () => {
      isMounted = false;
    };
  }, []);

  // Xử lý lưu hồ sơ qua PATCH /members/me (Member) hoặc PUT /api/auth/me (Admin/Moderator)
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileSuccessMsg('');
    setProfileErrorMsg('');

    if (!name.trim()) {
      setProfileErrorMsg('Vui lòng nhập họ và tên nhân sự.');
      return;
    }

    if (phone) {
      const phoneErr = validatePhone(phone);
      if (phoneErr) {
        setProfileErrorMsg(phoneErr);
        return;
      }
    }

    setIsSavingProfile(true);
    try {
      await updateProfile({
        fullName: name.trim(),
        name: name.trim(),
        phone: phone.trim(),
      });
      setProfileSuccessMsg('Cập nhật thông tin hồ sơ trên máy chủ thành công!');
      setTimeout(() => setProfileSuccessMsg(''), 4000);
    } catch (err) {
      setProfileErrorMsg(err?.response?.data?.message || err?.message || 'Không thể cập nhật hồ sơ lúc này.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Xử lý đổi mật khẩu qua POST /api/auth/password/change
  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (passwordRequestPending.current) return;
    setPassSuccessMsg('');
    setPassErrorMsg('');

    const validationError = passwordChangeError(currentPassword, newPassword, confirmPassword);
    if (validationError) {
      setPassErrorMsg(validationError);
      return;
    }

    passwordRequestPending.current = true;
    setIsChangingPass(true);
    try {
      await changePassword({
        oldPassword: currentPassword,
        newPassword: newPassword,
        newPasswordRepeat: confirmPassword,
      });
      if (!passwordFormMounted.current) return;
      setPassSuccessMsg('Mật khẩu đã được thay đổi thành công.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrentPass(false);
      setShowNewPass(false);
    } catch (err) {
      if (passwordFormMounted.current) {
        setPassErrorMsg(err.message || 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu cũ.');
      }
    } finally {
      passwordRequestPending.current = false;
      if (passwordFormMounted.current) setIsChangingPass(false);
    }
  };

  const isAdmin = user?.role === 'admin';

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F9F4] text-[#1F2A37] font-sans antialiased">
      <Header />

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Breadcrumb & Title */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#5B6776] mb-1">
              <span>Hệ thống nội bộ</span>
              <span>/</span>
              <span className="text-[#006B2C] font-semibold">Hồ sơ tài khoản</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold font-heading text-[#1F2A37] tracking-tight">
              Hồ Sơ & Bảo Mật Tài Khoản
            </h1>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirmLogoutOpen(true)}
            className="self-start sm:self-auto text-[#D92D20] hover:bg-[#FFF5F5] hover:border-[#D92D20]/40 hover:text-[#D92D20] gap-2 shadow-xs"
          >
            <span className="material-symbols-outlined text-base">logout</span>
            <span>Đăng xuất phiên</span>
          </Button>
        </div>

        {/* Grid Layout: User summary card on left, details on right */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Card Thông tin tóm tắt bên trái */}
          <div className="lg:col-span-1 space-y-6">
            <ProfileSummary user={user} isAdmin={isAdmin} setActiveTab={setActiveTab} />

            {/* Quick Tips */}
            <div className="bg-[#EBF1E8] rounded-2xl p-4 border border-[#DDE5D9] text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-[#006B2C]">
                <span className="material-symbols-outlined text-base">verified_user</span>
                <span>Quy chuẩn bảo mật nội bộ</span>
              </div>
              <p className="text-[#5B6776] leading-relaxed text-[11px]">
                Theo chính sách bảo mật hệ thống ReHome, nhân sự bắt buộc đổi mật khẩu định kỳ và không chia sẻ token xác thực cho bên thứ ba.
              </p>
            </div>
          </div>

          {/* Cột Chi tiết bên phải (Tabs: Profile / Password / Sessions) */}
          <div className="lg:col-span-2 space-y-6">
            {/* Tabs Header */}
            <ProfileTabs activeTab={activeTab} setActiveTab={setActiveTab} />

            {/* TAB 1: THÔNG TIN CÁ NHÂN (F-010) */}
            {activeTab === 'profile' && (
              <ProfileEditor user={user} profile={{
                name, setName, phone, setPhone, isLoadingProfile,
                isSavingProfile, profileSuccessMsg, profileErrorMsg, handleSaveProfile,
              }} />
            )}

            {/* TAB 2: ĐỔI MẬT KHẨU (F-008) */}
            {activeTab === 'security' && (
              <PasswordForm password={{
                currentPassword, setCurrentPassword, newPassword, setNewPassword, confirmPassword, setConfirmPassword,
                showCurrentPass, setShowCurrentPass, showNewPass, setShowNewPass, isChangingPass,
                passSuccessMsg, setPassSuccessMsg, passErrorMsg, handleChangePassword,
              }} />
            )}

            {/* TAB 3: PHIÊN LÀM VIỆC & THIẾT BỊ */}
            {activeTab === 'sessions' && (
              <ProfileSessions user={user} onRequestLogout={() => setConfirmLogoutOpen(true)} />
            )}
          </div>
        </div>
      </main>

      <ConfirmDialog
        isOpen={confirmLogoutOpen}
        onClose={() => setConfirmLogoutOpen(false)}
        onConfirm={async () => {
          await logout?.();
          setConfirmLogoutOpen(false);
        }}
        title="Xác nhận đăng xuất"
        description="Bạn có chắc chắn muốn đăng xuất? Mọi thao tác chưa lưu trên màn hình hiện tại sẽ bị mất."
        confirmLabel="Đăng xuất"
        variant="danger"
        loading={Boolean(loggingOut)}
      />
    </div>
  );
}

function profileFormValues(user) {
  const account = user ?? {};
  return {
    name: account.fullName || account.name || '',
    phone: account.phone || '',
    avatar: account.avatarUrl || account.avatar || '',
  };
}

function passwordChangeError(currentPassword, newPassword, confirmPassword) {
  if (!currentPassword) return 'Vui lòng nhập mật khẩu hiện tại.';
  return validatePassword(newPassword) || validateConfirmPassword(confirmPassword, newPassword);
}

function ProfileAvatar({ user }) {
  return (
    <div className="w-24 h-24 rounded-2xl bg-[#E8F5E9] text-[#006B2C] border-2 border-[#006B2C]/20 shadow-sm flex items-center justify-center font-bold mb-4 select-none">
      <span className="material-symbols-outlined text-4xl">person</span>
    </div>
  );
}

function ProfileAccountFacts({ user, isAdmin }) {
  const roleDisplay = getRoleLabel(
    user.authorities || user.rawRole || user.role || (isAdmin ? 'ADMIN' : 'MODERATOR')
  );
  return (
    <div className="w-full mt-6 pt-6 border-t border-[#DDE5D9] space-y-3 text-left text-xs">
      <div className="flex justify-between items-center">
        <span className="text-[#5B6776]">Mã tài khoản:</span>
        <span className="font-mono font-bold text-[#1F2A37]">
          {user.memberCode || (isAdmin ? 'ADM-OFFICIAL' : 'MOD-OFFICIAL')}
        </span>
      </div>
      <div className="flex justify-between items-center">
        <span className="text-[#5B6776]">Vai trò:</span>
        <span className="text-[11px] font-semibold text-[#006B2C]">
          {roleDisplay}
        </span>
      </div>
      <div className="flex justify-between items-center">
        <span className="text-[#5B6776]">Số điện thoại:</span>
        <span className="font-semibold text-[#1F2A37]">{user.phone || 'Chưa cập nhật'}</span>
      </div>
      <div className="flex justify-between items-center">
        <span className="text-[#5B6776]">Xác thực Email:</span>
        <span className="inline-flex items-center gap-1 font-semibold text-[#006B2C]">
          <span className="material-symbols-outlined text-sm">verified</span>
          <span>{user.emailVerified ? 'Đã xác thực' : 'Đang kích hoạt'}</span>
        </span>
      </div>
      {user.accountId && (
        <div className="flex justify-between items-start pt-1 border-t border-[#DDE5D9]/50">
          <span className="text-[#5B6776]">ID tài khoản:</span>
          <span className="font-mono text-[10px] text-[#717971] truncate max-w-[150px]">
            {user.accountId}
          </span>
        </div>
      )}
    </div>
  );
}

function ProfileSummary({ user, isAdmin, setActiveTab }) {
  const account = user ?? {};
  return (
    <div className="bg-white rounded-2xl border border-[#DDE5D9] p-6 shadow-card flex flex-col items-center text-center">
      {/* Avatar */}
      <ProfileAvatar user={account} setActiveTab={setActiveTab} />

      {/* Tên & vai trò */}
      <h2 className="text-lg font-bold text-[#1F2A37]">
        {account.fullName || account.name || 'Nhân sự ReHome'}
      </h2>
      <p className="text-xs text-[#5B6776] mt-0.5">{account.email}</p>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        {isAdmin ? (
          <Badge variant="info" className="bg-[#E0F2F1] text-[#00685F] border-[#80CBC4] font-bold">
            Quản trị viên
          </Badge>
        ) : (
          <Badge variant="success" className="bg-[#ECFDF3] text-[#006B2C] border-[#ABEFC6] font-bold">
            Nhân viên điểm ký gửi
          </Badge>
        )}
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#ECFDF3] text-[#006B2C]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#006B2C] animate-pulse"></span>
          Đang hoạt động
        </span>
      </div>

      {/* Thông tin chi tiết xác thực từ Backend */}
      <ProfileAccountFacts user={account} isAdmin={isAdmin} />
    </div>
  );
}

function ProfileTabs({ activeTab, setActiveTab }) {
  return (
    <div className="bg-white rounded-2xl border border-[#DDE5D9] p-1.5 flex gap-1 shadow-xs text-xs font-bold">
      <button
        type="button"
        id="tab-profile-info"
        onClick={() => setActiveTab('profile')}
        className={`flex-1 py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition-all ${
          activeTab === 'profile'
            ? 'bg-[#006B2C] text-white shadow-xs'
            : 'text-[#5B6776] hover:text-[#1F2A37] hover:bg-[#F6F9F4]'
        }`}
      >
        <span className="material-symbols-outlined text-base">badge</span>
        <span>Thông tin cá nhân</span>
      </button>
      <button
        type="button"
        id="tab-profile-security"
        onClick={() => setActiveTab('security')}
        className={`flex-1 py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition-all ${
          activeTab === 'security'
            ? 'bg-[#006B2C] text-white shadow-xs'
            : 'text-[#5B6776] hover:text-[#1F2A37] hover:bg-[#F6F9F4]'
        }`}
      >
        <span className="material-symbols-outlined text-base">lock_reset</span>
        <span>Đổi mật khẩu</span>
      </button>
      <button
        type="button"
        id="tab-profile-sessions"
        onClick={() => setActiveTab('sessions')}
        className={`flex-1 py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition-all ${
          activeTab === 'sessions'
            ? 'bg-[#006B2C] text-white shadow-xs'
            : 'text-[#5B6776] hover:text-[#1F2A37] hover:bg-[#F6F9F4]'
        }`}
      >
        <span className="material-symbols-outlined text-base">devices</span>
        <span>Phiên làm việc</span>
      </button>
    </div>
  );
}

function ProfileEditor({ user, profile }) {
  const {
    name, setName, phone, setPhone, isLoadingProfile,
    isSavingProfile, profileSuccessMsg, profileErrorMsg, handleSaveProfile,
  } = profile;
  return (
    <div className="bg-white rounded-2xl border border-[#DDE5D9] p-6 sm:p-8 shadow-card space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold text-[#1F2A37]">Cập nhật thông tin tài khoản</h3>
          <p className="text-xs text-[#5B6776] mt-0.5">
            Dữ liệu hồ sơ tài khoản được đồng bộ và bảo vệ theo phân quyền hệ thống.
          </p>
        </div>
        {isLoadingProfile && (
          <span className="inline-flex items-center gap-1.5 text-xs text-[#006B2C] font-semibold">
            <span className="w-3.5 h-3.5 border-2 border-[#006B2C] border-t-transparent rounded-full animate-spin"></span>
            <span>Đang tải...</span>
          </span>
        )}
      </div>

      {profileSuccessMsg && (
        <div className="p-3.5 rounded-xl bg-[#E8F5E9] border border-[#006B2C]/30 text-[#006B2C] text-xs font-semibold flex items-center gap-2 animate-fadeIn">
          <span className="material-symbols-outlined text-base">check_circle</span>
          <span>{profileSuccessMsg}</span>
        </div>
      )}

      {profileErrorMsg && (
        <div className="p-3.5 rounded-xl bg-[#FFF5F5] border border-[#D92D20]/30 text-[#D92D20] text-xs font-semibold flex items-center gap-2">
          <span className="material-symbols-outlined text-base">error</span>
          <span>{profileErrorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSaveProfile} className="space-y-4">
        {/* Họ tên */}
        <div>
          <label htmlFor="user-name-input" className="block text-xs font-semibold text-[#1F2A37] mb-1.5">
            Họ và tên nhân sự <span className="text-[#D92D20]">*</span>
          </label>
          <input
            id="user-name-input"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nguyễn Văn A"
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DDE5D9] bg-white focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/15 outline-none text-[#1F2A37]"
          />
        </div>

        {/* Email (Disabled) */}
        <div>
          <label htmlFor="user-email-input" className="block text-xs font-semibold text-[#1F2A37] mb-1.5">
            Email đăng nhập (Cố định theo hệ thống xác thực)
          </label>
          <input
            id="user-email-input"
            type="email"
            disabled
            value={user?.email || ''}
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DDE5D9] bg-[#F6F9F4] text-[#5B6776] cursor-not-allowed outline-none font-mono"
          />
        </div>

        {/* Số điện thoại */}
        <div>
          <label htmlFor="user-phone-input" className="block text-xs font-semibold text-[#1F2A37] mb-1.5">
            Số điện thoại liên hệ (Định dạng: 0xxxxxxxxx)
          </label>
          <input
            id="user-phone-input"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0912345678"
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DDE5D9] bg-white focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/15 outline-none text-[#1F2A37]"
          />
        </div>

        <div className="pt-4 flex justify-end">
          <Button
            type="submit"
            id="btn-save-profile"
            variant="primary"
            size="md"
            loading={isSavingProfile}
            disabled={isSavingProfile}
            className="gap-2"
          >
            {isSavingProfile ? (
              <span>Đang lưu...</span>
            ) : (
              <>
                <span className="material-symbols-outlined text-base">save</span>
                <span>Lưu thông tin hồ sơ</span>
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

function PasswordFields({ password }) {
  const {
    currentPassword, setCurrentPassword, newPassword, setNewPassword, confirmPassword, setConfirmPassword,
    showCurrentPass, setShowCurrentPass, showNewPass, setShowNewPass, isChangingPass,
  } = password;
  return (
    <>
      <div>
        <label htmlFor="current-pass-input" className="block text-xs font-semibold text-[#1F2A37] mb-1.5">
          Mật khẩu hiện tại <span className="text-[#D92D20]">*</span>
        </label>
        <div className="relative">
          <input
            id="current-pass-input"
            autoComplete="current-password"
            disabled={isChangingPass}
            type={showCurrentPass ? 'text' : 'password'}
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-xl border border-[#DDE5D9] bg-white focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/15 outline-none text-[#1F2A37]"
          />
          <button
            type="button"
            disabled={isChangingPass}
            aria-label={showCurrentPass ? 'Ẩn mật khẩu hiện tại' : 'Hiện mật khẩu hiện tại'}
            aria-controls="current-pass-input"
            aria-pressed={showCurrentPass}
            onClick={() => setShowCurrentPass(!showCurrentPass)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B6776] hover:text-[#1F2A37] rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#006B2C]"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-lg">
              {showCurrentPass ? 'visibility_off' : 'visibility'}
            </span>
          </button>
        </div>
      </div>

      {/* Mật khẩu mới */}
      <div>
        <label htmlFor="new-pass-input" className="block text-xs font-semibold text-[#1F2A37] mb-1.5">
          Mật khẩu mới <span className="text-[#D92D20]">*</span>
        </label>
        <div className="relative">
          <input
            id="new-pass-input"
            autoComplete="new-password"
            disabled={isChangingPass}
            type={showNewPass ? 'text' : 'password'}
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Tối thiểu 6 ký tự"
            className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-xl border border-[#DDE5D9] bg-white focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/15 outline-none text-[#1F2A37]"
          />
          <button
            type="button"
            disabled={isChangingPass}
            aria-label={showNewPass ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
            aria-controls="new-pass-input confirm-pass-input"
            aria-pressed={showNewPass}
            onClick={() => setShowNewPass(!showNewPass)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5B6776] hover:text-[#1F2A37] rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#006B2C]"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-lg">
              {showNewPass ? 'visibility_off' : 'visibility'}
            </span>
          </button>
        </div>
      </div>

      {/* Xác nhận mật khẩu mới */}
      <div>
        <label htmlFor="confirm-pass-input" className="block text-xs font-semibold text-[#1F2A37] mb-1.5">
          Xác nhận mật khẩu mới <span className="text-[#D92D20]">*</span>
        </label>
        <input
          id="confirm-pass-input"
          autoComplete="new-password"
          disabled={isChangingPass}
          type={showNewPass ? 'text' : 'password'}
          required
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Nhập lại mật khẩu mới"
          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DDE5D9] bg-white focus:border-[#006B2C] focus:ring-2 focus:ring-[#006B2C]/15 outline-none text-[#1F2A37]"
        />
      </div>
    </>
  );
}

function PasswordForm({ password }) {
  const { passSuccessMsg, setPassSuccessMsg, passErrorMsg, isChangingPass, handleChangePassword } = password;
  return (
    <div className="bg-white rounded-2xl border border-[#DDE5D9] p-6 sm:p-8 shadow-card space-y-6">
      <div>
        <h3 className="text-base font-bold text-[#1F2A37]">Đổi mật khẩu tài khoản</h3>
        <p className="text-xs text-[#5B6776] mt-0.5">
          Mật khẩu mới tối thiểu 6 ký tự.
        </p>
      </div>

      {passSuccessMsg && (
        <div role="status" aria-atomic="true" className="p-3.5 rounded-xl bg-[#E8F5E9] border border-[#006B2C]/30 text-[#006B2C] text-xs font-semibold flex items-center gap-2">
          <span aria-hidden="true" className="material-symbols-outlined text-base">check_circle</span>
          <span className="flex-1">{passSuccessMsg}</span>
          <button type="button" aria-label="Đóng thông báo thành công" onClick={() => setPassSuccessMsg('')} className="p-1 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#006B2C]">
            <span aria-hidden="true" className="material-symbols-outlined text-base">close</span>
          </button>
        </div>
      )}

      {passErrorMsg && (
        <div id="password-change-error" role="alert" className="p-3.5 rounded-xl bg-[#FFF5F5] border border-[#D92D20]/30 text-[#D92D20] text-xs font-semibold flex items-center gap-2">
          <span aria-hidden="true" className="material-symbols-outlined text-base">error</span>
          <span>{passErrorMsg}</span>
        </div>
      )}

      <form id="profile-password-form" onSubmit={handleChangePassword} aria-busy={isChangingPass} aria-describedby={passErrorMsg ? 'password-change-error' : undefined} className="space-y-4">
        {/* Mật khẩu hiện tại */}
        <PasswordFields password={password} />

        <div className="pt-4 flex justify-end">
          <Button
            type="submit"
            id="btn-submit-change-pass"
            variant="primary"
            size="md"
            loading={isChangingPass}
            disabled={isChangingPass}
            className="gap-2"
          >
            {isChangingPass ? (
              <span>Đang cập nhật mật khẩu...</span>
            ) : (
              <>
                <span className="material-symbols-outlined text-base">lock_reset</span>
                <span>Cập nhật mật khẩu mới</span>
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

function ProfileSessions({ user, onRequestLogout }) {
  return (
    <div className="bg-white rounded-2xl border border-[#DDE5D9] p-6 sm:p-8 shadow-card space-y-6">
      <div>
        <h3 className="text-base font-bold text-[#1F2A37]">Lịch sử phiên đăng nhập nội bộ</h3>
        <p className="text-xs text-[#5B6776] mt-0.5">
          Quản lý phiên xác thực hiện tại được ký số bằng JWT Token trên máy chủ ReHome.
        </p>
      </div>

      <div className="space-y-3">
        {/* Current Session */}
        <div className="p-4 rounded-xl border border-[#006B2C]/30 bg-[#E8F5E9]/40 flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#006B2C] text-white flex items-center justify-center">
              <span className="material-symbols-outlined text-xl">laptop_chromebook</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#1F2A37]">Phiên hoạt động hiện tại</span>
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-[#006B2C] text-white">
                  Đang hoạt động
                </span>
              </div>
              <p className="text-[11px] text-[#5B6776] mt-0.5">
                Tài khoản: {user?.email} • Vai trò: {getRoleLabel(user?.authorities || user?.role)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="pt-2 flex justify-between items-center text-xs text-[#5B6776] border-t border-[#DDE5D9]">
        <span>Đăng xuất khỏi hệ thống:</span>
        <button
          type="button"
          onClick={onRequestLogout}
          className="px-4 py-2 font-bold text-xs rounded-xl bg-[#FFF5F5] text-[#D92D20] border border-[#D92D20]/20 hover:bg-[#FEE4E2] transition-colors"
        >
          Đăng xuất phiên này
        </button>
      </div>
    </div>
  );
}
