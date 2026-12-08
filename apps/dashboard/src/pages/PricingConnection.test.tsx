import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, it, expect, beforeEach } from 'vitest';
import { renderWithProviders } from '../test/helpers';
import { api } from '../lib/api';
import PricingConnection from './PricingConnection';

const scope = vi.hoisted(() => ({ propertyId: 'portfolio' }));
const properties = [{id:'north',name:'North House'},{id:'south',name:'South House'}];
vi.mock('../context/PropertyContext', () => ({ useProperty: () => ({propertyId:scope.propertyId, properties}) }));
vi.mock('../lib/api', () => ({api:{get:vi.fn(),post:vi.fn()}}));

function fixture() {
  const state = {
    provider:'Demo', propertyIds:['north','south'], version:1,
    accounts:[{id:'account',name:'Shared account',listings:[
      {id:'one',pms:'test',name:'North listing',syncOn:true},
      {id:'two',pms:'test',name:'South listing',syncOn:true},
    ]}],
    properties:properties.map(p => ({propertyId:p.id,accountId:null,mappings:[],enabled:false,busy:false,lastSuccess:null,next:null,intervalMinutes:null})),
    intervals:[60,360], defaultIntervalMinutes:360,
  };
  vi.mocked(api.get).mockImplementation(async (path, config) => ({data: path.endsWith('rate-plans')
    ? [{id:'plan-'+config?.params.propertyId,roomTypeId:'room',type:'bar',isActive:true,name:'Flexible',channelCodes:['booking_engine']}]
    : path.endsWith('rooms/types') ? [{id:'room',name:'Studio'}] : state}));
  vi.mocked(api.post).mockResolvedValue({data:{}});
  return state;
}
beforeEach(() => { vi.clearAllMocks();scope.propertyId = 'portfolio'; });

it('previews the same listing for two properties before enabling', async () => {
  fixture();
  vi.mocked(api.post).mockImplementation(async path => {
    if (path.endsWith('preview')) return {data:{previewToken:'preview-token',results:properties.map(p => ({
      propertyId:p.id,to:'2027-06-30',rooms:[{listing:'one',currency:'GBP',to:p.id==='south' ? '2027-05-01' : '2027-06-30',
        limitedByPlanEnd:p.id==='south',sample:[{date:'2026-07-01',price:80,minStay:2}]}],
    }))}};
    return {data:{}};
  });
  const user = userEvent.setup();
  renderWithProviders(<PricingConnection />);
  await user.click(await screen.findByRole('checkbox',{name:'Select all'}));
  await user.click(screen.getByRole('button',{name:'Set up matches'}));
  for (const property of properties) {
    await user.selectOptions(await screen.findByLabelText('Listing for '+property.name), 'one');
    const form = within(screen.getByRole('group',{name:property.name}));
    await form.findByRole('option',{name:'Studio · Flexible'});
    await user.selectOptions(form.getByLabelText('Rate plan for '+property.name),'plan-'+property.id);
    await user.click(within(screen.getByRole('group',{name:property.name})).getByRole('button',{name:'Add match'}));
  }
  expect(screen.queryByRole('button',{name:/Enable sync/})).not.toBeInTheDocument();
  await user.click(screen.getByRole('button',{name:'Preview prices'}));
  expect(await screen.findAllByText('2-night minimum')).toHaveLength(2);
  expect(screen.getAllByText(/Last bookable night.*2027/)).toHaveLength(2);
  expect(screen.getByText('· Rate plan ends on this date')).toBeVisible();
  expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/preview$/),expect.objectContaining({matches:[
    expect.objectContaining({propertyId:'north',accountId:'account',mappings:[expect.objectContaining({id:'one',ratePlanId:'plan-north'})]}),
    expect.objectContaining({propertyId:'south',accountId:'account',mappings:[expect.objectContaining({id:'one',ratePlanId:'plan-south'})]}),
  ]}),expect.anything());
  await user.click(screen.getByRole('button',{name:'Enable sync for 2 properties'}));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/enable$/),{version:1,previewToken:'preview-token'},expect.anything()));
});

it('limits individual actions to the property in view and keeps the default frequency at portfolio scope', async () => {
  scope.propertyId = 'north';
  const state = fixture();
  Object.assign(state.properties[0], {enabled:true,accountId:'account',mappings:[{id:'one',pms:'test',ratePlanId:'plan-north',propertyId:'north',roomTypeId:'room'}]});
  const user = userEvent.setup();
  renderWithProviders(<PricingConnection />);
  expect(await screen.findByRole('checkbox',{name:'North House'})).toBeChecked();
  expect(screen.queryByRole('checkbox',{name:'South House'})).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Default check frequency')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button',{name:'Check now'}));
  expect(api.post).toHaveBeenCalledWith(expect.stringMatching(/check$/),{version:1,propertyIds:['north']},expect.anything());
});

it('shows linked listing names in the property list and keeps both listings visible in setup', async () => {
  const state = fixture();
  for (const [index, property] of state.properties.entries()) {
    Object.assign(property, {enabled:true,accountId:'account',mappings:[{
      id:index?'two':'one',pms:'test',ratePlanId:'plan-'+property.propertyId,propertyId:property.propertyId,roomTypeId:'room',
    }]});
  }
  const user = userEvent.setup();
  renderWithProviders(<PricingConnection />);
  const table = await screen.findByRole('region',{name:'Property sync'});
  expect(within(table).getByRole('link',{name:'View rate plan for North listing at North House'}))
    .toHaveAttribute('href','/rate-plans/plan-north?propertyId=portfolio&ratePropertyId=north');
  expect(within(table).getByText('South listing')).toBeVisible();
  await user.click(screen.getByRole('checkbox',{name:'North House'}));
  await user.click(screen.getByRole('button',{name:'Set up matches'}));
  const setup = within(screen.getByRole('group',{name:'North House'}));
  const picker = setup.getByLabelText('Listing for North House');
  expect(picker).toHaveValue('one');
  expect(within(picker).getByRole('option',{name:'North listing · Matched here'})).toBeDisabled();
  expect(within(picker).getByRole('option',{name:'South listing · Also used by South House'})).toBeEnabled();
  expect(setup.getByRole('button',{name:'Add match'})).toBeDisabled();
});
