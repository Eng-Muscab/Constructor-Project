<?php

/*
 * The one list of permissions. The Roles page shows exactly these, and a new one added here is saved and given to the
 * admin role by itself (App\Support\Permissions). A permission is "<verb> <module>", e.g. "edit projects".
 */
return [
    'modules' => [
        'dashboard' => ['view'],

        'projects' => ['view', 'create', 'edit', 'delete'],
        'project status' => ['manage'],
        'extra money' => ['manage'],
        'work categories' => ['view', 'create', 'edit', 'delete'],

        'employees' => ['view', 'create', 'edit', 'delete'],
        'departments' => ['view', 'create', 'edit', 'delete'],
        'positions' => ['view', 'create', 'edit', 'delete'],
        'customers' => ['view', 'create', 'edit', 'delete'],
        'attendance' => ['view', 'create'],

        'materials' => ['view', 'create', 'edit', 'delete'],
        'equipment' => ['view', 'create', 'edit', 'delete'],

        'transactions' => ['view'],
        'cancelled payments' => ['manage'],
        'payment methods' => ['view', 'create', 'edit', 'delete'],
        'waafi settings' => ['view', 'edit'],
        'revenues' => ['view', 'create', 'edit', 'delete'],
        'expense categories' => ['view', 'create', 'edit', 'delete'],
        'construction expenses' => ['view', 'create', 'edit', 'delete', 'pay'],
        'payroll periods' => ['view'],
        'payroll' => ['create', 'approve', 'pay'],

        'reports' => ['view'],

        'users' => ['view', 'create', 'edit', 'delete'],
        'roles' => ['view', 'create', 'edit', 'delete'],
        'organizations' => ['edit'],
        'settings' => ['manage'],
        'logs' => ['view'],
        'trash items' => ['view'],
    ],

    /*
     * The modules under each heading of the menu (resources/js/src/lib/sidebar.ts), in the order of the Roles page, with
     * the name people see on the screen. Messages of the server use the same names.
     */
    'menu' => [
        'Dashboard' => ['dashboard' => 'Dashboard'],
        // "Project" keeps these apart from the departments of the employees.
        'Projects' => ['projects' => 'Projects', 'project status' => 'Project Status', 'extra money' => 'Extra Money', 'work categories' => 'Project Departments'],
        'People' => ['employees' => 'Employees', 'departments' => 'Departments', 'positions' => 'Titles', 'customers' => 'Customers', 'attendance' => 'Attendance'],
        'Equipment' => ['materials' => 'Materials', 'equipment' => 'Machines'],
        'Finance & Payroll' => [
            'transactions' => 'Transactions', 'cancelled payments' => 'Cancelled Payments', 'payment methods' => 'Payment Methods', 'waafi settings' => 'Waafi',
            'revenues' => 'Receipts', 'expense categories' => 'Expense Categories', 'construction expenses' => 'Expense Charges',
            'payroll periods' => 'Payroll', 'payroll' => 'Payroll',
        ],
        'Reports' => ['reports' => 'Reports'],
        'System' => ['users' => 'Users', 'roles' => 'Roles', 'organizations' => 'Organization', 'settings' => 'Settings', 'logs' => 'Activity Logs', 'trash items' => 'Deleted Records'],
    ],

    /*
     * The server can do these, but no screen uses them yet, so nobody can be given them and the server refuses them.
     * When a screen is made, move its line to the modules above.
     */
    'without_screen' => [
        'chart of accounts' => ['view', 'create', 'edit', 'delete'],
        'cash accounts' => ['view', 'create', 'edit', 'delete'],
        'bank accounts' => ['view', 'create', 'edit', 'delete'],
        'fiscal periods' => ['view', 'create', 'edit', 'delete'],
        'payroll periods' => ['create', 'edit', 'delete'],
        'journal entries' => ['post'],
        'company profile' => ['view', 'edit'],
        'organizations' => ['view'],
        'work activities' => ['edit'],
        'project budgets' => ['create', 'approve'],
        'material requests' => ['create', 'approve'],
        'purchase orders' => ['create', 'approve'],
        'supplier invoices' => ['create', 'approve', 'pay'],
        'materials' => ['receive', 'issue', 'transfer', 'return'],
        'inventory' => ['adjust'],
    ],
];
