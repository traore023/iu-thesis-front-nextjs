'use client';

import Image from 'next/image';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteAllImages,
  deleteImage,
  fetchHistory,
  uploadImage,
  type ImageEntry,
  type PredictionResponse
} from '../lib/api';

function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatVotes(votes: Record<string, number>): string {
  const entries = Object.entries(votes);
  if (entries.length === 0) {
    return 'Henüz oy yok';
  }
  return entries
    .map(([label, count]) => `${label}: ${count}`)
    .join(' · ');
}

export default function Page() {
  const [history, setHistory] = useState<ImageEntry[]>([]);
  const [prediction, setPrediction] = useState<PredictionResponse | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cameraVisible, setCameraVisible] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    setError(null);
    try {
      const items = await fetchHistory();
      setHistory(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Görüntü geçmişi yüklenemedi');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedFile]);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const file = selectedFile ?? fileInputRef.current?.files?.[0] ?? null;
      if (!file) {
        setError('Lütfen bir görsel seçin.');
        return;
      }
      setUploading(true);
      setError(null);
      try {
        const result = await uploadImage(file);
        setPrediction(result);
        if (result.image) {
          setHistory(prev => [result.image!, ...prev.filter(item => item.filename !== result.image!.filename)]);
        }
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        setSelectedFile(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Yükleme sırasında hata oluştu.');
      } finally {
        setUploading(false);
      }
    },
    [selectedFile]
  );

  const stopCamera = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
    }
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraVisible(false);
  }, []);

  const handleOpenCamera = useCallback(() => {
    setCameraError(null);
    setCameraVisible(true);
  }, []);

  const capturePhoto = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) {
      setCameraError('Görüntü yakalanamadı.');
      return;
    }
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCameraError('Tuval kullanılamıyor.');
      return;
    }
    ctx.drawImage(video, 0, 0, width, height);
    canvas.toBlob(blob => {
      if (!blob) {
        setCameraError('Yakalama yapılamadı.');
        return;
      }
      const file = new File([blob], `capture-${Date.now()}.png`, { type: 'image/png' });
      setSelectedFile(file);
      stopCamera();
    }, 'image/png');
  }, [stopCamera]);

  const handleCloseCamera = useCallback(() => {
    setCameraError(null);
    stopCamera();
  }, [stopCamera]);

  useEffect(() => {
    if (!cameraVisible) {
      return;
    }
    let cancelled = false;

    const enableCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        streamRef.current = stream;
        const attachStream = () => {
          const video = videoRef.current;
          if (!video) {
            return;
          }
          video.srcObject = stream;
          void video.play().catch(() => undefined);
        };
        if (videoRef.current) {
          attachStream();
        } else {
          requestAnimationFrame(attachStream);
        }
      } catch (err) {
        setCameraError(err instanceof Error ? err.message : 'Kameraya erişilemiyor.');
      }
    };

    void enableCamera();

    return () => {
      cancelled = true;
    };
  }, [cameraVisible]);

  useEffect(() => {
    return () => {
      const stream = streamRef.current;
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      streamRef.current = null;
    };
  }, []);

  const handleDeleteImage = useCallback(
    async (filename: string) => {
      if (!confirm('Bu görüntü geçmişten silinsin mi?')) return;
      try {
        await deleteImage(filename);
        setHistory(prev => prev.filter(item => item.filename !== filename));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Silme işlemi başarısız.');
      }
    },
    []
  );

  const handleDeleteAll = useCallback(async () => {
    if (!confirm('Kaydedilen tüm görüntüler silinsin mi?')) return;
    try {
      await deleteAllImages();
      setHistory([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Silme işlemi başarısız.');
    }
  }, []);

  const decision = prediction?.decision;
  const perModel = prediction?.per_model ?? [];

  return (
    <main>
      {cameraVisible ? (
        <div className="camera-overlay">
          <div className="camera-card">
            <video ref={videoRef} className="camera-video" autoPlay playsInline muted />
            <canvas ref={canvasRef} className="camera-canvas" />
            {cameraError ? <div className="alert error" style={{ marginTop: '1rem' }}>{cameraError}</div> : null}
            <div className="camera-actions">
              <button className="btn" type="button" onClick={capturePhoto}>
                Fotoğraf çek
              </button>
              <button className="btn secondary" type="button" onClick={handleCloseCamera}>
                Kapat
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <h1>Tümör Tespiti Oylama Paneli</h1>
      <p className="muted" style={{ marginBottom: '2.25rem', maxWidth: '720px' }}>
        YOLO çıkarımını başlatmak için bir tıbbi görüntü yükleyin, üç modelin ortak kararını görüntüleyin ve inceleme geçmişini kontrol edin. Birleştirme uzlaşıya vardığında arşivlenen görüntüler otomatik olarak etiketlenir.
      </p>

      {error ? (
        <div className="alert error">{error}</div>
      ) : null}

      <section className="card">
        <h2>Yeni tahmin</h2>
        <p style={{ marginTop: 0, color: '#64748b' }}>
          Kabul edilen formatlar: JPEG, PNG, BMP, TIFF (önerilen boyut ≤ 10&nbsp;MB).
        </p>
        <form onSubmit={handleSubmit}>
          <label
            htmlFor="file-upload"
            className={`upload-dropzone${uploading ? ' disabled' : ''}`}
            onDragOver={event => event.preventDefault()}
            onDrop={event => {
              event.preventDefault();
              if (uploading) return;
              const droppedFile = event.dataTransfer.files?.[0];
              if (droppedFile) {
                setSelectedFile(droppedFile);
              }
              event.dataTransfer.clearData();
            }}
          >
            <input
              ref={fileInputRef}
              id="file-upload"
              type="file"
              accept="image/*"
              multiple={false}
              onChange={event => {
                const pickedFile = event.target.files?.[0];
                setSelectedFile(pickedFile ?? null);
              }}
            />
            <div className="dropzone-content">
              <div className="icon" aria-hidden>📤</div>
              {selectedFile ? (
                <>
                  <p style={{ marginBottom: '0.25rem' }}>
                    <strong>{selectedFile.name}</strong>
                  </p>
                  <span className="helper">Analize hazır — &quot;Analizi başlat&quot; seçeneğine tıklayın</span>
                </>
              ) : (
                <>
                  <p><strong>Görüntünüzü buraya bırakın</strong> ya da göz atmak için tıklayın</p>
                  <span className="helper">Formatlar: JPG, PNG, BMP, TIFF • maks ~10&nbsp;MB</span>
                </>
              )}
            </div>
          </label>
          {previewUrl ? (
            <div className="selected-preview">
              <Image
                src={previewUrl}
                alt={selectedFile?.name ?? 'Ön izleme'}
                width={320}
                height={240}
                unoptimized
              />
            </div>
          ) : null}
          <div className="button-row">
            <button className="btn" type="submit" disabled={uploading}>
              {uploading ? 'Analiz sürüyor…' : 'Analizi başlat'}
            </button>
            <button
              className="btn secondary"
              type="button"
              onClick={handleOpenCamera}
              disabled={cameraVisible || uploading}
            >
              📷&nbsp;Kamera
            </button>
            <button
              className="btn secondary"
              type="button"
              onClick={() => {
                if (fileInputRef.current) fileInputRef.current.value = '';
                setPrediction(null);
                setError(null);
                setSelectedFile(null);
                setCameraError(null);
                stopCamera();
              }}
            >
              Sıfırla
            </button>
          </div>
        </form>
      </section>

      {decision ? (
        <section className="card">
          {prediction?.image ? (
            <div className="alert success" style={{ marginTop: '1.5rem' }}>
              Tahmin başarıyla tamamlandı.
            </div>
          ) : null}

          <h2>Sonuç</h2>
          {prediction?.image ? (
            <div className="result-preview">
              <div className="preview-wrapper">
                <Image
                  className="preview-image"
                  src={prediction.image.url}
                  alt={prediction.image.original_name ?? prediction.image.filename}
                  width={640}
                  height={480}
                  unoptimized
                />
              </div>
              <div className="prediction-card" style={{ height: '100%' }}>
                     <h3>Nihai karar</h3>
              <p>
                <strong>Sınıf&nbsp;:</strong>{' '}
                {decision.final_class_name ?? 'Belirsiz'}
              </p>
              <p>
                <strong>Uyum&nbsp;:</strong> {decision.agreement} / {decision.max_confidence ?? perModel.length}
              </p>
              <p>
                <strong>Birikimli güven&nbsp;:</strong>{' '}
                {decision.confidence !== null ? `${decision.confidence.toFixed(3)} / ${decision.max_confidence ?? perModel.length}` : '—'}
              </p>
              <p>
                <strong>Güven yüzdesi:&nbsp;</strong>{' '}
                {decision.confidence !== null && (decision.max_confidence ?? perModel.length) > 0
                  ? `${(
                      Math.min(
                        decision.confidence / (decision.max_confidence ?? perModel.length),
                        1
                      ) * 100
                    ).toFixed(0)} %`
                  : '—'}
              </p>
              <p>
                <strong>Oylar&nbsp;:</strong> {formatVotes(decision.votes)}
              </p>
              {decision.reason ? <p style={{ color: '#b91c1c' }}>{decision.reason}</p> : null}
              </div>
            </div>
          ) : null}

          <div className="prediction-grid">
            {perModel.map(model => (
              <div key={model.model_name} className="prediction-card">
                <h3>{model.model_name}</h3>
                {model.top_detection ? (
                  <>
                    <p>
                      <strong>Sınıf&nbsp;:</strong> {model.top_detection.class_name}
                    </p>
                    <p>
                      <strong>Güven&nbsp;:</strong> {model.top_detection.confidence.toFixed(3)}
                    </p>
                    <p>
                      <strong>Kutu&nbsp;:</strong> [{model.top_detection.bbox.xmin.toFixed(1)}, {model.top_detection.bbox.ymin.toFixed(1)}] → [{model.top_detection.bbox.xmax.toFixed(1)}, {model.top_detection.bbox.ymax.toFixed(1)}]
                    </p>
                  </>
                ) : (
                  <p>Tespit yok.</p>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="card">
        <div className="history-header">
          <div>
            <h2>Görüntü geçmişi</h2>
            <p className="muted">
              {loadingHistory ? 'Yükleniyor…' : `${history.length} görüntü saklandı.`}
            </p>
          </div>
          <button className="btn danger" type="button" onClick={handleDeleteAll} disabled={history.length === 0}>
            Hepsini sil
          </button>
        </div>

        {history.length === 0 ? (
          <p style={{ color: '#94a3b8', marginTop: '1.5rem' }}>
            Henüz arşivlenmiş bir görüntü yok. Geçmişi doldurmak için bir tahmin başlatın.
          </p>
        ) : (
          <div className="list-grid" style={{ marginTop: '1.5rem' }}>
            {history.map(item => (
              <article key={item.filename} className="image-card">
                <header className="meta-line">
                  <span className="image-title" title={item.original_name ?? item.filename}>
                    {item.original_name ?? 'Yükleme'}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>{formatBytes(item.size_bytes)}</span>
                </header>
                <Image
                  src={item.url}
                  alt={item.original_name ?? item.filename}
                  width={320}
                  height={240}
                  loading="lazy"
                  unoptimized
                />
                <div className="meta">
                  <span className="filename">
                    <strong>Dosya:</strong> {item.filename}
                  </span>
                  <span>
                    <strong>Tarih:</strong> {new Date(item.created_at).toLocaleString()}
                  </span>
                </div>
                <div className="button-row" style={{ marginTop: '0.5rem' }}>
                  <a className="btn secondary" href={item.url} target="_blank" rel="noreferrer">
                    Aç
                  </a>
                  <button className="btn danger" type="button" onClick={() => void handleDeleteImage(item.filename)}>
                    Sil
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
