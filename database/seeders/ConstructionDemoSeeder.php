<?php

namespace Database\Seeders;

use App\Enums\UserStatus;
use App\Enums\UserType;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Seeder;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;

class ConstructionDemoSeeder extends Seeder
{
    private const CITIES = [
        'Muqdisho', 'Hargeysa', 'Boosaaso', 'Garoowe', 'Kismaayo',
        'Baydhabo', 'Beledweyne', 'Jowhar', 'Berbera', 'Borama',
        'Burco', 'Gaalkacyo', 'Marka', 'Afgooye', 'Dhuusamareeb',
    ];

    private const PEOPLE = [
        ['Cabdiraxmaan', 'Warsame'], ['Ayaan', 'Maxamed'], ['Fadumo', 'Cali'],
        ['Yuusuf', 'Axmed'], ['Hodan', 'Cabdi'], ['Mahad', 'Nuur'],
        ['Sahra', 'Xasan'], ['Ibraahim', 'Cumar'], ['Deeqa', 'Jama'],
        ['Cabdullaahi', 'Faarax'], ['Ifraax', 'Ismaaciil'], ['Maxamuud', 'Aadan'],
        ['Maryan', 'Cismaan'], ['Khaalid', 'Ducaale'], ['Nimco', 'Xirsi'],
    ];

    private const USER_ROLES = [
        'Site Manager', 'Project Engineer', 'Site Supervisor', 'Procurement Officer',
        'Store Keeper', 'Accountant', 'Finance', 'HR Officer', 'Equipment Manager',
        'Safety Officer', 'Quality Inspector', 'Civil Engineer', 'Electrical Technician',
        'Logistics Coordinator', 'Project Auditor',
    ];

    public function run(): void
    {
        $this->call([
            RolePermissionSeeder::class,
            ConstructionSeeder::class,
        ]);

        $companyId = (int) DB::table('companies')->where('code', 'DEFAULT')->value('id');
        if ($companyId < 1) {
            throw new \RuntimeException('The default construction company could not be found.');
        }
        $branchId = (int) DB::table('users')
            ->where('company_id', $companyId)
            ->whereNotNull('branch_id')
            ->value('branch_id');
        if ($branchId < 1) {
            $branchId = (int) DB::table('branches')->orderBy('id')->value('id');
        }
        if ($branchId < 1) {
            throw new \RuntimeException('A branch is required to seed the legacy expense categories table.');
        }

        DB::transaction(function () use ($companyId, $branchId): void {
            $users = $this->seedUsers($companyId);
            $today = Carbon::today();

            $departmentNames = [
                'Maamulka Mashruuca', 'Injineernimada', 'Soo-iibinta', 'Maaliyadda',
                'Shaqaalaha', 'Hawlaha Goobta', 'Badbaadada', 'Hubinta Tayada',
                'Bakhaarka', 'Gaadiidka', 'Korontada', 'Biyaha iyo Tuubooyinka',
                'Qandaraasyada', 'Qorshaynta', 'Dayactirka',
            ];
            $departments = $this->seedRows('departments', ['company_id', 'code'], $companyId, array_map(
                fn (string $name, int $index) => [
                    'code' => sprintf('SOM-DEP-%02d', $index + 1),
                    'name' => $name,
                    'description' => "Waaxda {$name} ee mashaariicda dhismaha.",
                    'is_active' => $index !== 14,
                ],
                $departmentNames,
                array_keys($departmentNames)
            ));

            $positionNames = [
                'Maareeyaha Mashruuca', 'Injineer Dhisme', 'Kormeeraha Goobta',
                'Sarkaal Soo-iibin', 'Maamulaha Bakhaarka', 'Xisaabiye',
                'Sarkaal Maaliyadeed', 'Sarkaal Shaqaale', 'Maamulaha Qalabka',
                'Sarkaal Badbaado', 'Kormeere Tayo', 'Injineer Madani',
                'Farsamayaqaan Koronto', 'Isku-duwaha Gaadiidka', 'Qandaraasle',
            ];
            $positions = $this->seedRows('positions', ['company_id', 'title'], $companyId, array_map(
                fn (string $title, int $index) => [
                    'department_id' => $departments[$index],
                    'title' => $title,
                    'description' => "Xilka {$title} ee shirkadda.",
                ],
                $positionNames,
                array_keys($positionNames)
            ));

            $projectsData = [
                'Dhismaha Iskuulka Hodan', 'Dayactirka Isbitaalka Banaadir',
                'Waddada KM4 ilaa Afgooye', 'Biyo-gelinta degmada Wadajir',
                'Dhismaha Suuqa Waaberi', 'Buundada webiga Shabeelle',
                'Xarunta caafimaadka Kismaayo', 'Dhismaha xarunta Garoowe',
                'Dayactirka dekedda Boosaaso', 'Iskuulka sare ee Hargeysa',
                'Waddada isku xirta Baydhabo', 'Bakhaarka agabka Jowhar',
                'Xarunta maamulka Berbera', 'Biyo-xireenka Beledweyne',
                'Dhismaha xarunta Dhuusamareeb',
            ];
            $projectStatuses = ['active', 'planning', 'active', 'on_hold', 'completed'];
            $projects = $this->seedRows('projects', ['company_id', 'reference'], $companyId, array_map(
                function (string $name, int $index) use ($today, $projectStatuses, $users): array {
                    $start = $today->copy()->startOfMonth()->subMonths(2 + ($index % 10));
                    $status = $projectStatuses[$index % count($projectStatuses)];
                    return [
                        'reference' => sprintf('SOM-PRJ-%03d', $index + 1),
                        'name' => $name,
                        'description' => "Mashruuc tusaale ah oo ka socda " . self::CITIES[$index],
                        'client_name' => ['Wasaaradda Waxbarashada', 'Maamulka Gobolka', "Hay'adda Horumarinta"][$index % 3],
                        'location' => self::CITIES[$index],
                        'planned_start_date' => $start->toDateString(),
                        'planned_end_date' => $start->copy()->addMonths(5)->endOfMonth()->toDateString(),
                        'actual_start_date' => in_array($status, ['active', 'completed'], true) ? $start->toDateString() : null,
                        'actual_end_date' => $status === 'completed' ? $start->copy()->addMonths(4)->endOfMonth()->toDateString() : null,
                        'contract_amount' => 85000 + ($index * 27500),
                        'currency_code' => 'USD',
                        'status' => $status,
                        'manager_user_id' => $users[$index],
                        'created_by' => $users[0],
                    ];
                },
                $projectsData,
                array_keys($projectsData)
            ));

            $workCategoryNames = [
                'Diyaarinta Goobta', 'Qodista iyo Carro-saarista', 'Aasaaska',
                'Dhismaha Darbiyada', 'Shubka iyo Birta', 'Saqafka',
                'Albaabada iyo Daaqadaha', 'Korontada', 'Biyaha iyo Tuubooyinka',
                'Dahaarka iyo Rinjiga', 'Sagxadaha', 'Waddooyinka',
                'Bullaacadaha', 'Qalabka Badbaadada', 'Nadiifinta Dhismaha',
            ];
            $this->seedRows('work_categories', ['company_id', 'code'], $companyId, array_map(
                fn (string $name, int $index) => [
                    'code' => sprintf('SOM-WC-%02d', $index + 1),
                    'name' => $name,
                    'description' => "Qaybta shaqada: {$name}.",
                    'is_active' => $index !== 14,
                ],
                $workCategoryNames,
                array_keys($workCategoryNames)
            ));

            $materialCategoryNames = [
                'Sibidh iyo Shub', 'Biraha Dhismaha', 'Ciid iyo Dhagax',
                'Baloogyada', 'Alwaax', 'Koronto', 'Tuubooyin',
                'Rinji iyo Dahaadh', 'Dahaar', 'Sagxado', 'Albaabo',
                'Daaqado', 'Qalab Gacmeed', 'Badbaado', 'Agab Kale',
            ];
            $materialCategories = $this->seedRows('material_categories', ['company_id', 'code'], $companyId, array_map(
                fn (string $name, int $index) => [
                    'code' => sprintf('SOM-MC-%02d', $index + 1),
                    'name' => $name,
                    'description' => "Agabka qaybta {$name}.",
                ],
                $materialCategoryNames,
                array_keys($materialCategoryNames)
            ));

            $materialNames = [
                ['Sibidh 50 kg', 'bac', 8.50], ['Bir la taaban karo 12 mm', 'xabbo', 9.25],
                ['Ciid webi', 'm3', 18.00], ['Dhagax jajaban', 'm3', 24.00],
                ['Baloog sibidh 20 cm', 'xabbo', 0.85], ['Biyo nadiif ah', 'm3', 4.00],
                ['Alwaax qaab-shub', 'xabbo', 12.50], ['Rinji gudaha cad', 'galaan', 22.00],
                ['Tuubo PVC 2 inch', 'xabbo', 6.75], ['Silig koronto 2.5 mm', 'duub', 31.00],
                ['Fiilo koronto 10 mm', 'mitir', 2.40], ['Albaab bir ah', 'xabbo', 145.00],
                ['Daaqad aluminium', 'xabbo', 95.00], ['Tile dhoobo 60x60', 'm2', 13.00],
                ['Dahaarka bitumen', 'galaan', 28.00],
            ];
            $materials = $this->seedRows('materials', ['company_id', 'code'], $companyId, array_map(
                fn (array $material, int $index) => [
                    'material_category_id' => $materialCategories[$index],
                    'code' => sprintf('SOM-MAT-%03d', $index + 1),
                    'name' => $material[0],
                    'unit' => $material[1],
                    'reorder_level' => 10 + ($index * 2),
                    'default_unit_cost' => $material[2],
                    'is_active' => $index !== 14,
                ],
                $materialNames,
                array_keys($materialNames)
            ));

            $employeeStatuses = ['active', 'active', 'active', 'on_leave', 'inactive'];
            $employees = $this->seedRows('employees', ['company_id', 'employee_no'], $companyId, array_map(
                function (array $person, int $index) use ($users, $departments, $positions, $today, $employeeStatuses): array {
                    return [
                        'user_id' => $users[$index],
                        'department_id' => $departments[$index],
                        'position_id' => $positions[$index],
                        'employee_no' => sprintf('SOM-EMP-%03d', $index + 1),
                        'first_name' => $person[0],
                        'last_name' => $person[1],
                        'email' => sprintf('demo.user%02d@example.test', $index + 1),
                        'phone' => sprintf('+25261%07d', 7100000 + ($index * 7919)),
                        'date_of_birth' => $today->copy()->subYears(25 + $index)->subDays($index * 3)->toDateString(),
                        'hire_date' => $index < 2
                            ? $today->copy()->subDays($index * 3)->toDateString()
                            : $today->copy()->subYears(1 + ($index % 7))->toDateString(),
                        'status' => $employeeStatuses[$index % count($employeeStatuses)],
                    ];
                },
                self::PEOPLE,
                array_keys(self::PEOPLE)
            ));

            $supplierNames = [
                'Sahan Agabka Dhismaha', 'Banaadir Sibidh iyo Bir', 'Hilaac Qalabka Korontada',
                'Barwaaqo Biyaha iyo Tuubooyinka', 'Horumar Alwaax iyo Albaabo',
                'Hodan Rinji iyo Dahaadh', 'Kismaayo Dhagax iyo Ciid', 'Garoowe Building Supply',
                'Boosaaso Qalabka Dekedda', 'Hargeysa Construction Supply',
                'Baydhabo Agabka Waddooyinka', 'Jowhar Hardware', 'Berbera Materials',
                'Shabeelle Aggregates', 'Daryeel Safety Equipment',
            ];
            $suppliers = $this->seedRows('suppliers', ['company_id', 'supplier_code'], $companyId, array_map(
                fn (string $name, int $index) => [
                    'supplier_code' => sprintf('SOM-SUP-%03d', $index + 1),
                    'name' => $name,
                    'contact_name' => implode(' ', self::PEOPLE[$index]),
                    'email' => sprintf('sales%02d@example.test', $index + 1),
                    'phone' => sprintf('+25261%07d', 6200000 + ($index * 3571)),
                    'tax_number' => sprintf('DEMO-TAX-%04d', $index + 1),
                    'address' => self::CITIES[$index] . ', Soomaaliya',
                    'status' => $index === 14 ? 'inactive' : 'active',
                ],
                $supplierNames,
                array_keys($supplierNames)
            ));

            $warehouses = $this->seedRows('warehouses', ['company_id', 'code'], $companyId, array_map(
                fn (int $index) => [
                    'code' => sprintf('SOM-WH-%02d', $index + 1),
                    'name' => 'Bakhaarka ' . self::CITIES[$index],
                    'project_id' => $projects[$index],
                    'location' => self::CITIES[$index] . ', Soomaaliya',
                    'is_active' => $index !== 14,
                ],
                range(0, 14)
            ));

            $equipmentNames = [
                ['Qodista ciidda', 'Mashiin culus'], ['Isku-darka shubka', 'Mashiin shub'],
                ['Matoorka biyaha', 'Biyo-gelin'], ['Koronto-dhaliye 30 kVA', 'Koronto'],
                ['Gaari xamuul', 'Gaadiid'], ['Wiish yar', 'Mashiin culus'],
                ['Mashiinka alxanka', 'Qalab koronto'], ['Mashiinka jarista birta', 'Qalab bir'],
                ['Gariiriyaha shubka', 'Mashiin shub'], ['Isku-miidaamiyaha dhulka', 'Mashiin culus'],
                ['Gaari qaadista ciidda', 'Gaadiid'], ['Mashiinka qodista godadka', 'Mashiin culus'],
                ['Bamka bullaacadaha', 'Biyo-gelin'], ['Qalabka cabbirka', 'Qalab injineernimo'],
                ['Matoor dayactir', 'Dayactir'],
            ];
            $this->seedRows('equipment', ['company_id', 'asset_no'], $companyId, array_map(
                fn (array $equipment, int $index) => [
                    'asset_no' => sprintf('SOM-AST-%03d', $index + 1),
                    'name' => $equipment[0],
                    'category' => $equipment[1],
                    'serial_no' => sprintf('DEMO-SN-%04d', $index + 1),
                    'purchase_date' => $today->copy()->subMonths(3 + $index)->toDateString(),
                    'purchase_cost' => 1800 + ($index * 625),
                    'status' => ['available', 'in_use', 'available', 'maintenance', 'retired'][$index % 5],
                    'notes' => 'Qalab tusaale ah oo loogu talagalay xogta demo.',
                ],
                $equipmentNames,
                array_keys($equipmentNames)
            ));

            $subcontractorNames = [
                'Hilaac Koronto', 'Sahan Biyo-gelin', 'Barwaaqo Rinji',
                'Horumar Waddooyin', 'Daryeel Amniga Goobta', 'Shabeelle Qodis',
                'Banaadir Alwaax', 'Kismaayo Saqafyo', 'Garoowe Dhagax-dhigis',
                'Hargeysa Alwaax iyo Bir', 'Baydhabo Dhisme', 'Jowhar Bullaacado',
                'Berbera Alxan', 'Muqdisho Sagxado', 'Najax Dayactir',
            ];
            $this->seedRows('subcontractors', ['company_id', 'code'], $companyId, array_map(
                fn (string $name, int $index) => [
                    'code' => sprintf('SOM-SC-%03d', $index + 1),
                    'name' => $name,
                    'contact_name' => implode(' ', self::PEOPLE[$index]),
                    'email' => sprintf('contact%02d@example.test', $index + 1),
                    'phone' => sprintf('+25261%07d', 5300000 + ($index * 2371)),
                    'registration_no' => sprintf('DEMO-REG-%04d', $index + 1),
                    'status' => $index === 14 ? 'inactive' : 'active',
                ],
                $subcontractorNames,
                array_keys($subcontractorNames)
            ));

            $accountNames = [
                ['Hantida Mashruuca', 'asset'], ['Qalabka Dhismaha', 'asset'],
                ['Lacagta Bangiga', 'asset'], ['Lacagta Caddaanka', 'asset'],
                ['Lacag Bixin Sugaysa', 'liability'], ['Dayn Alaab-qeybiye', 'liability'],
                ['Raasamaalka Shirkadda', 'equity'], ['Dakhliga Qandaraasyada', 'revenue'],
                ['Dakhliga Adeegyada', 'revenue'], ['Kharashka Agabka', 'expense'],
                ['Mushaharka Shaqaalaha', 'expense'], ['Kharashka Gaadiidka', 'expense'],
                ['Kharashka Dayactirka', 'expense'], ['Kharashka Korontada', 'expense'],
                ['Kharashka Badbaadada', 'expense'],
            ];
            $this->seedRows('chart_of_accounts', ['company_id', 'code'], $companyId, array_map(
                fn (array $account, int $index) => [
                    'code' => sprintf('SOM-COA-%03d', $index + 1),
                    'name' => $account[0],
                    'account_type' => $account[1],
                    'normal_balance' => in_array($account[1], ['asset', 'expense'], true) ? 'debit' : 'credit',
                    'is_control_account' => in_array($index, [0, 4, 6], true),
                    'is_active' => true,
                ],
                $accountNames,
                array_keys($accountNames)
            ));

            $this->seedRows('cash_accounts', ['company_id', 'code'], $companyId, array_map(
                fn (int $index) => [
                    'code' => sprintf('SOM-CASH-%02d', $index + 1),
                    'name' => 'Sanduuqa ' . self::CITIES[$index],
                    'currency_code' => 'USD',
                    'opening_balance' => 2500 + ($index * 850),
                    'is_active' => $index !== 14,
                ],
                range(0, 14)
            ));

            $this->seedRows('bank_accounts', ['company_id', 'code'], $companyId, array_map(
                fn (int $index) => [
                    'code' => sprintf('SOM-BANK-%02d', $index + 1),
                    'bank_name' => 'Bangiga Tusaale - ' . self::CITIES[$index],
                    'account_name' => 'Mashruuca ' . self::CITIES[$index],
                    'account_number' => sprintf('DEMO-ACCT-%04d', $index + 1),
                    'currency_code' => 'USD',
                    'opening_balance' => 12000 + ($index * 3700),
                    'is_active' => $index !== 14,
                ],
                range(0, 14)
            ));

            $expenseCategoryNames = [
                'Agabka Dhismaha', 'Mushaharka Shaqaalaha', 'Gaadiidka iyo Shidaalka',
                'Dayactirka Qalabka', 'Kirada Mashiinnada', 'Badbaadada Goobta',
                'Korontada', 'Biyaha', 'Isgaarsiinta', 'Hoyga Shaqaalaha',
                'Rarista Alaabta', 'Nadaafadda', 'Kormeerka Tayada',
                'Canshuuraha iyo Ruqsadaha', 'Kharashyo Kale',
            ];
            $expenseCategories = $this->seedRows('expense_categories', ['company_id', 'code'], $companyId, array_map(
                fn (string $name, int $index) => [
                    'branch_id' => $branchId,
                    'code' => sprintf('SOM-EXC-%02d', $index + 1),
                    'name' => $name,
                    'description' => "Qaybta kharashka: {$name}.",
                    'is_active' => $index !== 14,
                ],
                $expenseCategoryNames,
                array_keys($expenseCategoryNames)
            ));

            $expenseDescriptions = [
                'Iibsashada sibidhka iyo birta', 'Mushaharka shaqaalaha goobta',
                'Shidaalka gaadiidka mashruuca', 'Dayactirka matoorka biyaha',
                'Kirada isku-darka shubka', 'Qalabka badbaadada shaqaalaha',
                'Biilka korontada ee goobta', 'Biyaha shaqaalaha dhismaha',
                'Isgaarsiinta kormeerayaasha', 'Hoyga shaqaalaha ka yimid gobollada',
                'Rarista agabka dhismaha', 'Nadaafadda goobta mashruuca',
                'Kormeerka tayada shubka', 'Ruqsadda dhismaha', 'Dayactir guud',
            ];
            $this->seedRows('construction_expenses', ['company_id', 'expense_no'], $companyId, array_map(
                fn (string $description, int $index) => [
                    'project_id' => $projects[$index],
                    'expense_category_id' => $expenseCategories[$index],
                    'submitted_by' => $users[$index],
                    'expense_no' => sprintf('SOM-EXP-%04d', $index + 1),
                    'description' => $description,
                    'amount' => 135 + ($index * 245),
                    'currency_code' => 'USD',
                    'expense_date' => $today->copy()->subDays($index * 3)->toDateString(),
                    'status' => ['approved', 'pending', 'approved'][$index % 3],
                    'approved_by' => $index % 3 === 1 ? null : $users[0],
                    'approved_at' => $index % 3 === 1 ? null : now(),
                ],
                $expenseDescriptions,
                array_keys($expenseDescriptions)
            ));

            $periodRows = [];
            for ($index = 14; $index >= 0; $index--) {
                $start = $today->copy()->startOfMonth()->subMonths($index);
                $periodRows[] = [
                    'name' => 'Xilliga Maaliyadeed ' . $start->format('M Y'),
                    'start_date' => $start->toDateString(),
                    'end_date' => $start->copy()->endOfMonth()->toDateString(),
                    'status' => $index === 0 ? 'open' : 'closed',
                    'closed_by' => $index === 0 ? null : $users[0],
                    'closed_at' => $index === 0 ? null : $start->copy()->endOfMonth()->setTime(17, 0)->toDateTimeString(),
                ];
            }
            $this->seedRows('fiscal_periods', ['company_id', 'start_date', 'end_date'], $companyId, $periodRows);

            $payrollRows = [];
            for ($index = 14; $index >= 0; $index--) {
                $start = $today->copy()->startOfMonth()->subMonths($index);
                $payrollRows[] = [
                    'name' => 'Mushaharka ' . $start->format('M Y'),
                    'start_date' => $start->toDateString(),
                    'end_date' => $start->copy()->endOfMonth()->toDateString(),
                    'payment_date' => $index === 0 ? null : $start->copy()->endOfMonth()->toDateString(),
                    'status' => 'draft',
                    'created_by' => $users[0],
                ];
            }
            $this->seedRows('payroll_periods', ['company_id', 'start_date', 'end_date'], $companyId, $payrollRows);

            $this->command?->info('Somali construction demo data is ready: 15 records per visible list, plus users and roles.');
        });
    }

    private function seedUsers(int $companyId): array
    {
        $rolePermissions = [
            'Site Manager' => ['view dashboard', 'view projects', 'view work categories', 'view employees', 'view departments', 'view positions', 'view users'],
            'Project Engineer' => ['view projects', 'view work categories', 'view materials'],
            'Site Supervisor' => ['view projects', 'view employees', 'view materials', 'view warehouses'],
            'Procurement Officer' => ['view suppliers', 'view materials', 'view material categories', 'view warehouses'],
            'Store Keeper' => ['view materials', 'view material categories', 'view warehouses'],
            'Accountant' => ['view dashboard', 'view chart of accounts', 'view cash accounts', 'view bank accounts', 'view expense categories', 'view construction expenses', 'view fiscal periods', 'view payroll periods'],
            'Finance' => ['view dashboard', 'view chart of accounts', 'view cash accounts', 'view bank accounts', 'view expense categories', 'view construction expenses', 'view fiscal periods'],
            'HR Officer' => ['view employees', 'view departments', 'view positions', 'view payroll periods'],
            'Equipment Manager' => ['view equipment', 'view employees', 'view projects'],
            'Safety Officer' => ['view employees', 'view projects'],
            'Quality Inspector' => ['view projects', 'view work categories'],
            'Civil Engineer' => ['view projects', 'view work categories', 'view materials'],
            'Electrical Technician' => ['view projects', 'view materials', 'view equipment'],
            'Logistics Coordinator' => ['view suppliers', 'view materials', 'view warehouses', 'view projects'],
            'Project Auditor' => ['view dashboard', 'view projects', 'view construction expenses', 'view chart of accounts'],
        ];

        $roles = [];
        foreach ($rolePermissions as $name => $permissions) {
            $role = Role::firstOrCreate(['name' => $name, 'guard_name' => 'web']);
            $role->syncPermissions(Permission::whereIn('name', $permissions)->where('guard_name', 'web')->get());
            $roles[] = $role;
        }

        $ids = [];
        foreach (self::PEOPLE as $index => [$firstName, $lastName]) {
            $email = sprintf('demo.user%02d@example.test', $index + 1);
            $username = sprintf('somali.demo.%02d', $index + 1);
            $user = User::withTrashed()->where('email', $email)->first();
            if (! $user) {
                $user = new User();
            }

            $attributes = [
                'company_id' => $companyId,
                'name' => "{$firstName} {$lastName}",
                'username' => $username,
                'email' => $email,
                'user_type' => UserType::USER,
                'phone' => sprintf('+25261%07d', 7100000 + ($index * 7919)),
                'address' => self::CITIES[$index] . ', Soomaaliya',
                'status' => ($index + 1) % 5 === 0 ? UserStatus::INACTIVE : UserStatus::ACTIVE,
            ];
            if (! $user->exists) {
                $attributes['password'] = Hash::make(Str::random(64));
            }

            $user->forceFill($attributes)->save();
            if ($user->trashed()) {
                $user->restore();
            }
            $user->syncRoles([$roles[$index]]);
            $ids[] = (int) $user->id;
        }

        return $ids;
    }

    private function seedRows(string $table, array $identityColumns, int $companyId, array $rows): array
    {
        $ids = [];
        foreach ($rows as $row) {
            $row['company_id'] = $companyId;
            $identity = Arr::only($row, $identityColumns);
            $id = DB::table($table)->where($identity)->value('id');

            if ($id) {
                DB::table($table)->where($identity)->update(Arr::except($row, ['created_at']) + ['updated_at' => now()]);
                $ids[] = (int) $id;
                continue;
            }

            $row['created_at'] = now();
            $row['updated_at'] = now();
            $ids[] = (int) DB::table($table)->insertGetId($row);
        }

        return $ids;
    }
}
