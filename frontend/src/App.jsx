import routes from "./routes.jsx";
import { BrowserRouter, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import BlacklistAlertProvider from "./components/BlacklistAlertProvider";
import "./App.css";

// หน้าที่ไม่ต้องแจ้งเตือน (login อยู่ที่ "/")
const NO_ALERT_PATHS = ["/"];

// หน้า DetectBlacklist ใน routes.jsx
const BLACKLIST_PATH = "/authorization/function/detect-blacklist";

function GlobalAlerts() {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // อ่านใหม่ทุกครั้งที่เปลี่ยนหน้า: ล็อกอินแล้วย้ายหน้า → เริ่ม polling,
  // ออกจากระบบ / token ถูกลบ → หยุด polling
  const token = localStorage.getItem("token");

  if (!token || NO_ALERT_PATHS.includes(pathname)) return null;

  return (
    <BlacklistAlertProvider
      onOpen={(violation) => navigate(BLACKLIST_PATH, { state: { violation } })}
    />
  );
}

function App() {
  return (
    <BrowserRouter>
      <GlobalAlerts />
      <Routes>
        {routes.map((route) => (
          <Route key={route.path} path={route.path} element={route.element} />
        ))}
      </Routes>
    </BrowserRouter>
  );
}

export default App;