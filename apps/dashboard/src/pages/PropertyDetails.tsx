import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useProperty } from '../context/PropertyContext';
import PropertyEditor from '../components/property/PropertyEditor';

export default function PropertyDetails() {
  const { id } = useParams();
  const { search } = useLocation();
  const selected = new URLSearchParams(search).get('propertyId');
  const { t } = useTranslation();
  const { properties, propertiesLoading } = useProperty();
  const { hasPermission } = useAuth();
  const property = properties.find(item => item.id === id);
  if (propertiesLoading) return <p role="status">{t('propertyScope.loading')}</p>;
  if (!property || !hasPermission('settings.manage')) return <p role="alert">Property unavailable.</p>;
  if (selected === 'portfolio') return <Navigate to="/properties?propertyId=portfolio" replace />;
  if (selected && selected !== id) return <Navigate to={`/properties/${encodeURIComponent(selected)}?propertyId=${encodeURIComponent(selected)}`} replace />;
  return <section>
    <Link to="/properties" className="mb-4 inline-flex min-h-11 items-center text-sm font-medium text-telivity-teal">← {t('propertyHub.title')}</Link>
    <h1 className="mb-1 text-2xl font-semibold text-telivity-navy">{property.name}</h1>
    <p className="mb-6 text-sm text-telivity-slate">{property.code} · Property details and photos</p>
    <PropertyEditor key={property.id} propertyId={property.id} />
  </section>;
}
