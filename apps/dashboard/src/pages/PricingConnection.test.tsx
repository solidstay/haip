import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, it, expect } from 'vitest';
import { renderWithProviders } from '../test/helpers';
import { api } from '../lib/api';
import PricingConnection from './PricingConnection';

vi.mock('../context/PropertyContext', () => ({ useProperty: () => ({propertyId:null, properties:[{id:'house',name:'North House'}]}) }));
vi.mock('../lib/api', () => ({api:{get:vi.fn(),post:vi.fn()}}));
it('matches a listing by name and requires a price preview before enabling sync', async () => {
  const state = {provider:'Demo',connected:false,propertyIds:['house'],enabled:false,version:1,listings:[] as unknown[],mappings:[],intervals:[60,360],intervalMinutes:360};
  vi.mocked(api.get).mockImplementation(async path => ({data: path.endsWith('rate-plans')
    ? [{id:'plan',roomTypeId:'room',type:'bar',isActive:true,name:'Flexible',channelCodes:['booking_engine']}]
    : path.endsWith('rooms/types') ? [{id:'room',name:'Studio'}] : {...state}}));
  vi.mocked(api.post).mockImplementation(async (path) => {
    if (path.endsWith('connect')) {state.connected=true; state.listings=[{id:'listing',pms:'test',name:'Studio listing',syncOn:true}];state.version++;}
    if (path.endsWith('preview')) return {data:{from:'2026-07-01',to:'2026-09-28',rooms:[{listing:'listing',currency:'GBP',sample:[{date:'2026-07-01',price:80,minStay:2}]}],previewToken:'preview-token'}};
    return {data:{}};
  });
  const user=userEvent.setup();
  renderWithProviders(<PricingConnection/>);
  await user.type(await screen.findByLabelText('Customer API key'),'fixture');
  await user.click(screen.getByRole('button',{name:'Connect account'}));
  await user.selectOptions(await screen.findByLabelText('Room and rate plan for Studio listing'),'plan');
  expect(screen.queryByRole('button',{name:'Enable sync'})).toBeNull();
  await user.click(screen.getByRole('button',{name:'Preview prices'}));
  expect(await screen.findByText('2-night minimum')).toBeVisible();
  expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/preview$/),expect.objectContaining({mappings:[{id:'listing',pms:'test',propertyId:'house',roomTypeId:'room',ratePlanId:'plan'}]}),expect.anything());
  await user.click(screen.getByRole('button',{name:'Enable sync'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/enable$/),{version:2,previewToken:'preview-token'},expect.anything()));
});
