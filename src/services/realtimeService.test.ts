import {afterEach,expect,it,vi} from 'vitest';
import {getSupabaseClient} from '../lib/supabase';
import {subscribeToUserTrainings,unsubscribeAll} from './realtimeService';
vi.mock('../lib/supabase',()=>({getSupabaseClient:vi.fn()}));
afterEach(()=>unsubscribeAll());
it('subscribes to explicitly assigned coach trainings and deduplicates overlapping delivery',()=>{
 const bindings: {filter:any;handler:(value:unknown)=>void}[]=[];
 const channel={on:vi.fn((_event,filter,handler)=>{bindings.push({filter,handler});return channel;}),subscribe:vi.fn(()=>channel)};
 vi.mocked(getSupabaseClient).mockReturnValue({channel:()=>channel,removeChannel:vi.fn()} as never);
 const receive=vi.fn();subscribeToUserTrainings('test-user',receive);
 const trainings=bindings.filter(b=>b.filter.table==='training_plan_items');
 expect(trainings.map(b=>b.filter.filter)).toEqual(['owner_id=eq.test-user','coach_id=eq.test-user','assigned_athlete_id=eq.test-user']);
 const event={table:'training_plan_items',eventType:'UPDATE',new:{id:'fixture',updated_at:'2026-11-06T10:00:00.000001Z'}};
 trainings[1].handler(event);trainings[0].handler(event);
 expect(receive).toHaveBeenCalledTimes(1);
 trainings[1].handler({...event,new:{...event.new,updated_at:'2026-11-06T10:00:00.000002Z'}});
 expect(receive).toHaveBeenCalledTimes(2);
});
