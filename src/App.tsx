import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ComposerProvider } from '@/context/ComposerContext';
import { PortfolioProvider } from '@/context/PortfolioContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { AdminPage } from '@/pages/AdminPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <PortfolioProvider>
          <ComposerProvider>
            <Routes>
              <Route path="/" element={<AdminPage />} />
              <Route path="/login" element={<AdminPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/admin/*" element={<AdminPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ComposerProvider>
        </PortfolioProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}
