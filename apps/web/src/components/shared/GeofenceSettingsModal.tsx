import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, MapPin, ShieldCheck, X } from 'lucide-react';
import { resolveAuthHeaders } from '../mobile/mobileAuth';

interface GeofenceSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
  getAuthHeaders?: () => Record<string, string>;
}

const RADIUS_PRESETS = [50, 100, 250, 500];

declare global {
  interface Window {
    google?: any;
  }
}

export function GeofenceSettingsModal({ isOpen, onClose, onSaved, getAuthHeaders }: GeofenceSettingsModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geofenceEnabled, setGeofenceEnabled] = useState(false);
  const [geofenceAddress, setGeofenceAddress] = useState('');
  const [geofenceLat, setGeofenceLat] = useState<string>('23.0225');
  const [geofenceLng, setGeofenceLng] = useState<string>('72.5714');
  const [geofenceRadiusMeters, setGeofenceRadiusMeters] = useState<number>(100);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const circleRef = useRef<any>(null);

  const googleMapsApiKey = (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setLoading(true);
    const headers = getAuthHeaders ? getAuthHeaders() : resolveAuthHeaders();
    fetch('/api/settings', { headers })
      .then(async (r) => {
        const res = await r.json();
        if (!r.ok) throw new Error(res?.error || 'Failed to load geofence settings.');
        const s = res.settings || {};
        setGeofenceEnabled(Boolean(s.geofenceEnabled));
        setGeofenceAddress(s.geofenceAddress || '');
        if (s.geofenceLat != null) setGeofenceLat(String(s.geofenceLat));
        if (s.geofenceLng != null) setGeofenceLng(String(s.geofenceLng));
        if (s.geofenceRadiusMeters != null) setGeofenceRadiusMeters(Number(s.geofenceRadiusMeters));
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Failed to load geofence settings.'))
      .finally(() => setLoading(false));
  }, [isOpen, getAuthHeaders]);

  // Load Google Maps script when API key is available
  useEffect(() => {
    if (!isOpen || !googleMapsApiKey) return;
    if (window.google?.maps) {
      setGoogleReady(true);
      return;
    }
    const existing = document.querySelector('script[data-google-maps-geofence="1"]');
    if (existing) {
      existing.addEventListener('load', () => setGoogleReady(true));
      return;
    }
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(googleMapsApiKey)}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.dataset.googleMapsGeofence = '1';
    script.onload = () => setGoogleReady(true);
    document.head.appendChild(script);
  }, [isOpen, googleMapsApiKey]);

  // Initialize Google Map + Marker + Circle + Places Autocomplete
  useEffect(() => {
    if (!isOpen || !googleReady || !window.google?.maps || !mapContainerRef.current) return;
    const lat = Number(geofenceLat) || 23.0225;
    const lng = Number(geofenceLng) || 72.5714;
    const center = { lat, lng };

    const map = new window.google.maps.Map(mapContainerRef.current, {
      center,
      zoom: 16,
      mapTypeControl: false,
      streetViewControl: false,
    });
    const marker = new window.google.maps.Marker({
      position: center,
      map,
      draggable: true,
    });
    const circle = new window.google.maps.Circle({
      map,
      center,
      radius: geofenceRadiusMeters,
      fillColor: '#BF935A',
      fillOpacity: 0.2,
      strokeColor: '#352618',
      strokeOpacity: 0.8,
      strokeWeight: 2,
    });

    const geocoder = new window.google.maps.Geocoder();
    const updatePosition = (newLat: number, newLng: number) => {
      setGeofenceLat(newLat.toFixed(6));
      setGeofenceLng(newLng.toFixed(6));
      marker.setPosition({ lat: newLat, lng: newLng });
      circle.setCenter({ lat: newLat, lng: newLng });
      geocoder.geocode({ location: { lat: newLat, lng: newLng } }, (results: any, status: string) => {
        if (status === 'OK' && results?.[0]?.formatted_address) {
          setGeofenceAddress(results[0].formatted_address);
        }
      });
    };

    marker.addListener('dragend', (e: any) => {
      updatePosition(e.latLng.lat(), e.latLng.lng());
    });
    map.addListener('click', (e: any) => {
      updatePosition(e.latLng.lat(), e.latLng.lng());
    });

    if (searchInputRef.current && window.google.maps.places) {
      const autocomplete = new window.google.maps.places.Autocomplete(searchInputRef.current);
      autocomplete.addListener('place_changed', () => {
        const place = autocomplete.getPlace();
        if (place.geometry?.location) {
          const pLat = place.geometry.location.lat();
          const pLng = place.geometry.location.lng();
          map.setCenter({ lat: pLat, lng: pLng });
          setGeofenceLat(pLat.toFixed(6));
          setGeofenceLng(pLng.toFixed(6));
          if (place.formatted_address) {
            setGeofenceAddress(place.formatted_address);
          }
          marker.setPosition({ lat: pLat, lng: pLng });
          circle.setCenter({ lat: pLat, lng: pLng });
        }
      });
    }

    mapInstanceRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;
  }, [isOpen, googleReady]);

  // Sync circle radius & marker when inputs change
  useEffect(() => {
    if (circleRef.current) {
      circleRef.current.setRadius(geofenceRadiusMeters);
    }
    const lat = Number(geofenceLat);
    const lng = Number(geofenceLng);
    if (!Number.isNaN(lat) && !Number.isNaN(lng) && mapInstanceRef.current && markerRef.current && circleRef.current) {
      const pos = { lat, lng };
      markerRef.current.setPosition(pos);
      circleRef.current.setCenter(pos);
      mapInstanceRef.current.setCenter(pos);
    }
  }, [geofenceLat, geofenceLng, geofenceRadiusMeters]);

  if (!isOpen) return null;

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser.');
      return;
    }
    setGpsLoading(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setGeofenceLat(lat.toFixed(6));
        setGeofenceLng(lng.toFixed(6));
        if (window.google?.maps) {
          const geocoder = new window.google.maps.Geocoder();
          geocoder.geocode({ location: { lat, lng } }, (results: any, status: string) => {
            if (status === 'OK' && results?.[0]?.formatted_address) {
              setGeofenceAddress(results[0].formatted_address);
            }
          });
        } else if (!geofenceAddress.trim()) {
          setGeofenceAddress(`Studio Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
        }
        setGpsLoading(false);
      },
      (geoErr) => {
        setError(geoErr.message || 'Unable to fetch current GPS location.');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const latStr = String(geofenceLat).trim();
    const lngStr = String(geofenceLng).trim();
    const parsedLat = latStr === '' ? NaN : Number(latStr);
    const parsedLng = lngStr === '' ? NaN : Number(lngStr);
    if (
      geofenceEnabled &&
      (Number.isNaN(parsedLat) || Number.isNaN(parsedLng) || parsedLat < -90 || parsedLat > 90 || parsedLng < -180 || parsedLng > 180)
    ) {
      setError('Please provide valid Latitude (-90 to 90) and Longitude (-180 to 180) coordinates.');
      return;
    }
    if (
      !Number.isFinite(geofenceRadiusMeters) ||
      geofenceRadiusMeters < 10 ||
      geofenceRadiusMeters > 10000
    ) {
      setError('Radius must be between 10m and 10,000m.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const headers = getAuthHeaders ? getAuthHeaders() : resolveAuthHeaders();
      const response = await fetch('/api/settings', {
        method: 'PATCH',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          geofenceEnabled,
          geofenceAddress: geofenceAddress.trim() || null,
          geofenceLat: Number.isNaN(parsedLat) ? null : parsedLat,
          geofenceLng: Number.isNaN(parsedLng) ? null : parsedLng,
          geofenceRadiusMeters,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.error || 'Failed to save geofence settings.');
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save geofence settings.');
    } finally {
      setSaving(false);
    }
  };

  const latNum = Number(geofenceLat) || 23.0225;
  const lngNum = Number(geofenceLng) || 72.5714;
  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${lngNum - 0.004}%2C${latNum - 0.004}%2C${lngNum + 0.004}%2C${latNum + 0.004}&layer=mapnik&marker=${latNum}%2C${lngNum}`;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        background: 'rgba(12, 12, 13, 0.52)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '580px',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: '#FFFFFF',
          borderRadius: '20px',
          padding: '20px',
          boxShadow: '0 24px 60px rgba(0,0,0,0.2)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#F4EFEA', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ShieldCheck size={18} color="#352618" />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
                Studio Geofence Area
              </h3>
              <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
                Staff Clock-In & Clock-Out is restricted inside this radius.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: '#F4F4F6', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} />
          </button>
        </div>

        {error && (
          <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#FEF3F2', color: '#B42318', fontSize: '12.5px', fontWeight: 600 }}>
            {error}
          </div>
        )}

        {loading ? (
          <div style={{ padding: '28px', textAlign: 'center', color: '#686869', fontSize: '13px' }}>
            Loading geofence configuration...
          </div>
        ) : (
          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: '12px',
                background: geofenceEnabled ? '#ECFDF3' : '#F9FAFB',
                border: `1px solid ${geofenceEnabled ? '#A6F4C5' : '#E5E7EB'}`,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#1D1D1F' }}>
                  Enforce Staff Geofence Gate
                </div>
                <div style={{ fontSize: '11.5px', color: '#686869' }}>
                  Block Staff Clock-In & Clock-Out if outside radius
                </div>
              </div>
              <input
                type="checkbox"
                checked={geofenceEnabled}
                onChange={(e) => setGeofenceEnabled(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: '#352618' }}
              />
            </label>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                <label style={{ fontSize: '12.5px', fontWeight: 700, color: '#1D1D1F' }}>
                  Studio Location &amp; Address
                </label>
                <button
                  type="button"
                  onClick={handleUseCurrentLocation}
                  disabled={gpsLoading}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid #D9D1C7',
                    background: '#F9F4EF',
                    color: '#352618',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <Crosshair size={13} />
                  {gpsLoading ? 'Fetching GPS...' : 'Use Current GPS Location'}
                </button>
              </div>
              <input
                ref={searchInputRef}
                type="text"
                value={geofenceAddress}
                onChange={(e) => setGeofenceAddress(e.target.value)}
                placeholder="Search Google address or enter studio address..."
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Map Preview */}
            <div style={{ borderRadius: '14px', overflow: 'hidden', border: '1px solid #E5E7EB', background: '#F9FAFB' }}>
              {googleMapsApiKey ? (
                <div ref={mapContainerRef} style={{ width: '100%', height: '210px' }} />
              ) : (
                <div>
                  <iframe
                    title="Geofence Location Preview"
                    src={osmEmbedUrl}
                    style={{ width: '100%', height: '190px', border: 'none', display: 'block' }}
                  />
                  <div style={{ padding: '7px 10px', fontSize: '11px', color: '#686869', background: '#FFFAEB', borderTop: '1px solid #FDE68A' }}>
                    Google Maps Preview active with live GPS fallback. Add <code>VITE_GOOGLE_MAPS_API_KEY</code> for interactive Google Places pin &amp; circle.
                  </div>
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#686869', marginBottom: '4px' }}>
                  Latitude
                </label>
                <input
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  value={geofenceLat}
                  onChange={(e) => setGeofenceLat(e.target.value)}
                  style={{ width: '100%', padding: '9px 10px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#686869', marginBottom: '4px' }}>
                  Longitude
                </label>
                <input
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  value={geofenceLng}
                  onChange={(e) => setGeofenceLng(e.target.value)}
                  style={{ width: '100%', padding: '9px 10px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '13px', boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label style={{ fontSize: '12.5px', fontWeight: 700, color: '#1D1D1F' }}>
                  Allowed Radius (meters)
                </label>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#BF935A' }}>
                  <MapPin size={12} style={{ verticalAlign: 'middle', marginRight: '3px' }} />
                  {geofenceRadiusMeters}m
                </span>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                {RADIUS_PRESETS.map((preset) => {
                  const selected = geofenceRadiusMeters === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setGeofenceRadiusMeters(preset)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '999px',
                        border: selected ? 'none' : '1px solid #E5E7EB',
                        background: selected ? '#352618' : '#FFFFFF',
                        color: selected ? '#FFFFFF' : '#1D1D1F',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {preset}m
                    </button>
                  );
                })}
              </div>
              <input
                type="number"
                min={10}
                max={10000}
                value={geofenceRadiusMeters}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val)) return;
                  setGeofenceRadiusMeters(Math.min(10000, Math.max(0, val)));
                }}
                style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '13px', boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={onClose}
                style={{ padding: '10px 16px', borderRadius: '10px', border: '1px solid #E5E7EB', background: '#FFFFFF', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                style={{ padding: '10px 18px', borderRadius: '10px', border: 'none', background: '#352618', color: '#FFFFFF', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
              >
                {saving ? 'Saving...' : 'Save Geofence'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
