import "./globals.css";

export const metadata = {
  title: "拾光 AI｜校園智慧失物招領",
  description: "AI 圖片辨識與雙向智慧媒合校園失物招領系統"
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-Hant">
      <body>{children}</body>
    </html>
  );
}
