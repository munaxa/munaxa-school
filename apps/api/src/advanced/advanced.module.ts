import { Module } from '@nestjs/common';
import { BusController } from './bus/bus.controller';
import { BusService } from './bus/bus.service';
import { BusRepository } from './bus/bus.repository';
import { AreaController } from './bus/area.controller';
import { AreaService } from './bus/area.service';
import { AreaRepository } from './bus/area.repository';
import { LibraryController } from './library/library.controller';
import { LibraryService } from './library/library.service';
import { LibraryRepository } from './library/library.repository';
import { InventoryController } from './inventory/inventory.controller';
import { InventoryService } from './inventory/inventory.service';
import { InventoryRepository } from './inventory/inventory.repository';
import { ClinicController } from './clinic/clinic.controller';
import { ClinicService } from './clinic/clinic.service';
import { ClinicRepository } from './clinic/clinic.repository';
import {
  BusLiveController,
  DriverController,
  ParentBusController,
  StudentBusController,
} from './bus-trips/bus-trip.controller';
import { BusTripService } from './bus-trips/bus-trip.service';
import { BusTripRepository } from './bus-trips/bus-trip.repository';
import { BusSkipReminderWorker } from './bus-trips/bus-skip-reminder.worker';
import { BusDirections } from './bus-trips/bus-directions';
import {
  HomeLocationController,
  ParentHomeLocationController,
} from './home-location/home-location.controller';
import { HomeLocationService } from './home-location/home-location.service';
import { HomeLocationRepository } from './home-location/home-location.repository';
import { RouteOrderController } from './route-order/route-order.controller';
import { RouteOrderService } from './route-order/route-order.service';
import { RouteOrderRepository } from './route-order/route-order.repository';
import { RoutePlanner } from './route-order/route-planner';
import { PresenceModule } from '../presence/presence.module';
import { CommunicationModule } from '../communication/communication.module';
import { ParentScopeService } from '../parent-portal/common/parent-scope.service';
import { StudentScopeService } from '../student-portal/common/student-scope.service';

/**
 * Advanced modules (Phase 14): Bus Tracking, Library, Inventory, and School Clinic. Each
 * controller is gated by the `FeatureFlagGuard` + `@RequireFeature(...)` so the whole module is
 * **disabled by default** and only reachable once a tenant enables the corresponding flag via
 * `/feature-flags`.
 */
@Module({
  imports: [CommunicationModule, PresenceModule],
  controllers: [
    BusController,
    AreaController,
    LibraryController,
    InventoryController,
    ClinicController,
    DriverController,
    ParentBusController,
    StudentBusController,
    BusLiveController,
    HomeLocationController,
    ParentHomeLocationController,
    RouteOrderController,
  ],
  providers: [
    BusService,
    BusRepository,
    AreaService,
    AreaRepository,
    LibraryService,
    LibraryRepository,
    InventoryService,
    InventoryRepository,
    ClinicService,
    ClinicRepository,
    BusTripService,
    BusTripRepository,
    BusSkipReminderWorker,
    BusDirections,
    HomeLocationService,
    HomeLocationRepository,
    RouteOrderService,
    RouteOrderRepository,
    RoutePlanner,
    ParentScopeService,
    StudentScopeService,
  ],
})
export class AdvancedModule {}
