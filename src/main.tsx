import './pauseControl'; // 要最先載入，才能接管遊戲之後建立的聲音
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);
