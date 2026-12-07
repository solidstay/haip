import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useProperty } from '../context/PropertyContext';
import PropertyWebsiteVisibility from '../components/property/PropertyWebsiteVisibility';
import PropertyEditor from '../components/property/PropertyEditor';
import { editorPageWidth } from '../components/layout/pageWidth';

export default function PropertyDetails() {
  const { id } = useParams();
  const { t } = useTranslation();
  const { properties, propertiesLoading } = useProperty();
  const { hasPermission } = useAuth();
  const property = properties.find(item => item.id === id);
  if (propertiesLoading) return <p role="status">{t('propertyScope.loading')}</p>;
  if (!property || !hasPermission('settings.manage')) return <p role="alert">Property unavailable.</p>;
  return <section className={editorPageWidth}>
    <h1 className="mb-1 text-2xl font-semibold text-telivity-navy">{property.name}</h1>
    <p className="mb-4 text-sm text-telivity-slate">{property.code} · Property settings and photos</p>
    <Link to={`/settings/booking-engine?propertyId=${encodeURIComponent(property.id)}`} className="mb-6 inline-flex min-h-11 items-center rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-telivity-navy hover:bg-telivity-light-grey">{t('settings.tabs.bookingEngine')} →</Link>
    <PropertyWebsiteVisibility key={`visibility-${property.id}`} propertyId={property.id} />
    <PropertyEditor key={property.id} propertyId={property.id} />
  </section>;
}
