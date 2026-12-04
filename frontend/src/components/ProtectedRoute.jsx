// src/components/ProtectedRoute.jsx
import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import apiClient from '../service/client';
import { getAllowedPaths, saveMenusToStorage, getMenusFromStorage } from '../utils/menuAccess';

// หน้าปลายทางเมื่อล็อกอินแล้วแต่ไม่มีสิทธิ์เข้าหน้านั้น
const FALLBACK_PATH = '/overview/dashboard';
// หน้า login
const LOGIN_PATH = '/';

function ProtectedRoute({ children }) {
  const location = useLocation();
  const [isAuthorized, setIsAuthorized] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const checkAccess = async () => {
      const token = localStorage.getItem('token');

      if (!token) {
        setIsAuthorized(false);
        setIsLoading(false);
        return;
      }

      try {
        // ตรวจสอบว่ามีเมนูใน localStorage หรือไม่
        let menus = getMenusFromStorage();

        // ถ้าไม่มี ให้ดึงจาก API
        if (!menus || menus.length === 0) {
          const { data } = await apiClient.get('/api/menus');
          menus = data;
          saveMenusToStorage(menus);
        }

        // สร้างรายการ path ที่อนุญาต
        const allowedPaths = getAllowedPaths(menus);

        // ตรวจสอบ path ปัจจุบัน
        const currentPath = location.pathname;

        // กรณีพิเศษสำหรับ /manageuser (เฉพาะ admin)
        if (currentPath === '/manageuser') {
          const user = JSON.parse(localStorage.getItem('user') || '{}');
          setIsAuthorized(user.role === 'admin');
        }
        // กรณีพิเศษสำหรับหน้าย่อยของ function (ต้องตรวจสอบว่ามีสิทธิ์เข้า function หลักหรือไม่)
        else if (currentPath.includes('/function/')) {
          // ดึง base path เช่น /enforcement/function
          const basePath = currentPath.split('/').slice(0, 3).join('/');
          setIsAuthorized(allowedPaths.has(basePath) || allowedPaths.has(currentPath));
        }
        // กรณีทั่วไป
        else {
          setIsAuthorized(allowedPaths.has(currentPath));
        }
      } catch (error) {
        console.error('Error checking menu access:', error);
        // ถ้า API error ให้ล้างข้อมูลแล้วกลับไป login
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        localStorage.removeItem('userMenus');
        setIsAuthorized(false);
      } finally {
        setIsLoading(false);
      }
    };

    checkAccess();
  }, [location.pathname]);

  // แสดง loading
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">กำลังตรวจสอบสิทธิ์...</p>
        </div>
      </div>
    );
  }

  if (isAuthorized === false) {
    const hasToken = !!localStorage.getItem('token');

    // ไม่มี token → login
    // มี token แต่ไม่มีสิทธิ์ → หน้า fallback
    // ถ้าหน้า fallback เองก็ไม่มีสิทธิ์ → login (กัน redirect วนซ้ำ)
    const target =
      hasToken && location.pathname !== FALLBACK_PATH ? FALLBACK_PATH : LOGIN_PATH;

    return <Navigate to={target} replace />;
  }

  return children;
}

export default ProtectedRoute;