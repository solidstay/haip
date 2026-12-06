import type { IcalFeed, IcalRoom, IcalRoomType } from './ical';

export const calendarGroupKey = (propertyId: string, roomTypeId: string, roomId?: string | null) =>
  JSON.stringify([propertyId, roomTypeId, roomId ?? null]);

export interface IcalUnitGroup {
  key: string;
  propertyId: string;
  roomTypeId: string;
  roomId: string | null;
  room?: IcalRoom;
  roomType?: IcalRoomType;
  imports: IcalFeed[];
  exports: IcalFeed[];
}

/** Group by verified scope and identity, never by display name or unit number. */
export function groupIcalCalendars(feeds: IcalFeed[], roomTypes: IcalRoomType[], rooms: IcalRoom[]): IcalUnitGroup[] {
  const groups = new Map<string, IcalUnitGroup>();
  const ensure = (propertyId: string, roomTypeId: string, roomId?: string | null) => {
    const key = calendarGroupKey(propertyId, roomTypeId, roomId);
    let group = groups.get(key);
    if (!group) {
      group = { key, propertyId, roomTypeId, roomId: roomId ?? null,
        room: rooms.find(room => room.propertyId === propertyId && room.roomTypeId === roomTypeId && room.id === roomId),
        roomType: roomTypes.find(type => type.propertyId === propertyId && type.id === roomTypeId),
        imports: [], exports: [] };
      groups.set(key, group);
    }
    return group;
  };
  for (const room of rooms) ensure(room.propertyId, room.roomTypeId, room.id);
  for (const feed of feeds) {
    const group = ensure(feed.propertyId, feed.roomTypeId, feed.roomId);
    (feed.direction === 'import' ? group.imports : group.exports).push(feed);
  }
  return [...groups.values()];
}
