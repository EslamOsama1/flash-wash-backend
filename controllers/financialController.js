const WashOrder = require('../models/WashOrder');
const Expense = require('../models/Expense');
const catchAsync = require('../utils/catchAsync');


exports.getFinancialStats = catchAsync(async (req, res, next) => {

    const { period = 'all', from, to } = req.query;

    const now = new Date();

    let startDate = null;
    let endDate = null;

    if (period === 'today') {
        startDate = new Date(now);
        startDate.setHours(0, 0, 0, 0);

        endDate = new Date(now);
        endDate.setHours(23, 59, 59, 999);
    }

    if (period === 'week') {
        startDate = new Date(now);

        startDate.setDate(
            startDate.getDate() - startDate.getDay()
        );

        startDate.setHours(0, 0, 0, 0);

        endDate = new Date(now);
        endDate.setHours(23, 59, 59, 999);
    }

    if (period === 'month') {
        startDate = new Date(
            now.getFullYear(),
            now.getMonth(),
            1
        );

        endDate = new Date(
            now.getFullYear(),
            now.getMonth() + 1,
            0,
            23,
            59,
            59,
            999
        );
    }

    if (period === 'year') {
        startDate = new Date(
            now.getFullYear(),
            0,
            1
        );

        endDate = new Date(
            now.getFullYear(),
            11,
            31,
            23,
            59,
            59,
            999
        );
    }

    if (period === 'custom') {

        if (!from || !to) {
            return res.status(400).json({
                status: 'fail',
                message:
                    'Both from and to dates are required for custom period',
            });
        }

        startDate = new Date(`${from}T00:00:00`);

        endDate = new Date(
            `${to}T23:59:59.999`
        );
    }

    const orderDateFilter = {
        paymentStatus: 'paid',
        status: { $ne: 'cancelled' },

        paidAt: {
            $exists: true,
            $ne: null,
        },
    };

    const expenseDateFilter = {};

    if (startDate && endDate) {

        orderDateFilter.paidAt.$gte =
            startDate;

        orderDateFilter.paidAt.$lte =
            endDate;

        expenseDateFilter.date = {
            $gte: startDate,
            $lte: endDate,
        };
    }


    const paidOrders = await WashOrder.find(
        orderDateFilter
    )
        .populate('package', 'name')
        .sort({ paidAt: 1 });

    const expenses = await Expense.find(
        expenseDateFilter
    ).sort({
        date: 1,
    });

    const getAddOns = (order) => {

        return Array.isArray(
            order.addOnSnapshots
        )
            ? order.addOnSnapshots
            : [];
    };

    // Legacy snapshots have no commission fields. Their entire commission belongs to the base.
    const getAddOnCommission = (item) =>
        (Number(item?.workerCommission) || 0) + (Number(item?.cafeCommission) || 0);

    const getAddOnRevenue = (order) => {

        return getAddOns(order).reduce(
            (sum, addOn) =>
                sum +
                (Number(addOn?.price) || 0),
            0
        );
    };

    const getAddOnCost = (order) => {

        return getAddOns(order).reduce(
            (sum, addOn) =>
                sum +
                (Number(addOn?.cost) || 0),
            0
        );
    };

    const getPackagePrice = (order) => {

        const storedPackagePrice =
            Number(order.packagePrice);

        if (
            Number.isFinite(
                storedPackagePrice
            )
        ) {
            return storedPackagePrice;
        }




        const totalPrice =
            Number(order.totalPrice) || 0;

        const addOnRevenue =
            getAddOnRevenue(order);

        return Math.max(
            totalPrice - addOnRevenue,
            0
        );
    };

    const getPackageCost = (order) => {

        const storedPackageCost =
            Number(order.packageCost);

        return Number.isFinite(
            storedPackageCost
        )
            ? storedPackageCost
            : 0;
    };

    const getWorkerCommission = (order) => {

        const value =
            Number(order.workerCommission);

        return Number.isFinite(value)
            ? value
            : 0;
    };

    const getCafeCommission = (order) => {

        const value =
            Number(order.cafeCommission);

        return Number.isFinite(value)
            ? value
            : 0;
    };

    const getOrderFinancials = (order) => {

        const addOnRevenue =
            getAddOnRevenue(order);

        const addOnCost =
            getAddOnCost(order);

        const packagePrice =
            getPackagePrice(order);

        const packageCost =
            getPackageCost(order);

        const workerCommission =
            getWorkerCommission(order);

        const cafeCommission =
            getCafeCommission(order);

        const calculatedRevenue =
            packagePrice +
            addOnRevenue;




        const totalRevenue =
            Number(order.totalPrice) ||
            calculatedRevenue;

        const orderCosts =
            packageCost +
            addOnCost +
            workerCommission +
            cafeCommission;

        const grossContribution =
            calculatedRevenue -
            packageCost -
            addOnCost;

        const netContribution =
            totalRevenue -
            orderCosts;

        return {
            packagePrice,
            packageCost,

            addOnRevenue,
            addOnCost,

            workerCommission,
            cafeCommission,

            totalRevenue,

            orderCosts,

            grossContribution,
            netContribution,
        };
    };

    let totalRevenue = 0;

    let totalPackageCosts = 0;

    let totalAddOnRevenue = 0;

    let totalAddOnCosts = 0;

    let totalWorkerCommissions = 0;

    let totalCafeCommissions = 0;


    paidOrders.forEach((order) => {

        const financials =
            getOrderFinancials(order);

        totalRevenue +=
            financials.totalRevenue;

        totalPackageCosts +=
            financials.packageCost;

        totalAddOnRevenue +=
            financials.addOnRevenue;

        totalAddOnCosts +=
            financials.addOnCost;

        totalWorkerCommissions +=
            financials.workerCommission;

        totalCafeCommissions +=
            financials.cafeCommission;
    });

    const totalOrderCosts =
        totalPackageCosts +
        totalAddOnCosts +
        totalWorkerCommissions +
        totalCafeCommissions;

    const paidOrdersCount =
        paidOrders.length;


    const completedOrdersCount =
        paidOrders.filter(
            (order) =>
                order.status === 'completed'
        ).length;

    const pendingPaymentsQuery = {
        paymentStatus: 'pending',
        status: { $ne: 'cancelled' },
    };


    if (startDate && endDate) {

        pendingPaymentsQuery.createdAt = {
            $gte: startDate,
            $lte: endDate,
        };
    }


    const pendingPaymentsCount =
        await WashOrder.countDocuments(
            pendingPaymentsQuery
        );
    const averageOrderValue =
        paidOrdersCount > 0
            ? totalRevenue /
            paidOrdersCount
            : 0;

    const startOfToday =
        new Date();

    startOfToday.setHours(
        0,
        0,
        0,
        0
    );


    const endOfToday =
        new Date();

    endOfToday.setHours(
        23,
        59,
        59,
        999
    );

    const todayOrders =
        paidOrders.filter((order) => {

            const paidAt =
                new Date(order.paidAt);

            return (
                paidAt >= startOfToday &&
                paidAt <= endOfToday
            );
        });

    const todayRevenue =
        todayOrders.reduce(
            (total, order) =>
                total +
                getOrderFinancials(order)
                    .totalRevenue,
            0
        );

    const revenueByPaymentMethod = {};

    paidOrders.forEach((order) => {

        const method =
            order.paymentMethod ||
            'unknown';


        if (
            !revenueByPaymentMethod[
            method
            ]
        ) {

            revenueByPaymentMethod[
                method
            ] = {

                revenue: 0,

                orders: 0,
            };
        }

        revenueByPaymentMethod[
            method
        ].revenue +=
            getOrderFinancials(order)
                .totalRevenue;


        revenueByPaymentMethod[
            method
        ].orders += 1;
    });
    const revenueByPackage = {};

    paidOrders.forEach((order) => {

        const financials =
            getOrderFinancials(order);

        const packageName =
            order.package?.name ||
            order.packageName ||
            'Unknown';

        if (
            !revenueByPackage[
            packageName
            ]
        ) {

            revenueByPackage[
                packageName
            ] = {

                revenue: 0,

                cost: 0,

                profit: 0,

                orders: 0,
            };
        }

        revenueByPackage[
            packageName
        ].revenue +=
            financials.packagePrice;

        // Order totals already include add-ons. Only split costs for item profitability.
        const addOnCommissions = getAddOns(order).reduce(
            (sum, item) => sum + getAddOnCommission(item), 0
        );
        const baseCommissions = financials.workerCommission + financials.cafeCommission
            - addOnCommissions;
        const totalBasePackageCost = financials.packageCost +
            (addOnCommissions ? Number(baseCommissions.toFixed(2)) : baseCommissions);

        revenueByPackage[
            packageName
        ].cost += totalBasePackageCost;

        revenueByPackage[
            packageName
        ].profit +=
            financials.packagePrice -
            totalBasePackageCost;

        revenueByPackage[
            packageName
        ].orders += 1;
    });




    const revenueByAddOn = {};

    let ordersWithAddOns = 0;


    paidOrders.forEach((order) => {

        const addOns =
            getAddOns(order);



        if (addOns.length === 0) {
            return;
        }


        ordersWithAddOns += 1;


        addOns.forEach((addOn) => {

            const addOnName =
                addOn?.name ||
                'Unknown';


            const addOnPrice =
                Number(addOn?.price) || 0;


            const addOnCost =
                (Number(addOn?.cost) || 0) + getAddOnCommission(addOn);


            if (
                !revenueByAddOn[
                addOnName
                ]
            ) {

                revenueByAddOn[
                    addOnName
                ] = {

                    revenue: 0,

                    cost: 0,

                    profit: 0,

                    orders: 0,
                };
            }


            revenueByAddOn[
                addOnName
            ].revenue +=
                addOnPrice;


            revenueByAddOn[
                addOnName
            ].cost +=
                addOnCost;


            revenueByAddOn[
                addOnName
            ].profit +=
                addOnPrice -
                addOnCost;


            revenueByAddOn[
                addOnName
            ].orders += 1;
        });
    });

    const upsellRate =
        paidOrdersCount > 0
            ? (
                ordersWithAddOns /
                paidOrdersCount
            ) * 100
            : 0;

    const dailyFinancials = {};


    const getDateKey = (dateValue) => {

        const date =
            new Date(dateValue);


        if (
            Number.isNaN(
                date.getTime()
            )
        ) {
            return null;
        }

        return date
            .toISOString()
            .split('T')[0];
    };


    paidOrders.forEach((order) => {

        const dateKey =
            getDateKey(order.paidAt);


        if (!dateKey) {
            return;
        }


        if (
            !dailyFinancials[
            dateKey
            ]
        ) {

            dailyFinancials[
                dateKey
            ] = {

                revenue: 0,

                packageCosts: 0,

                addOnCosts: 0,

                workerCommissions: 0,

                cafeCommissions: 0,

                orderCosts: 0,

                generalExpenses: 0,

                orders: 0,
            };
        }


        const financials =
            getOrderFinancials(order);


        dailyFinancials[
            dateKey
        ].revenue +=
            financials.totalRevenue;


        dailyFinancials[
            dateKey
        ].packageCosts +=
            financials.packageCost;


        dailyFinancials[
            dateKey
        ].addOnCosts +=
            financials.addOnCost;


        dailyFinancials[
            dateKey
        ].workerCommissions +=
            financials.workerCommission;


        dailyFinancials[
            dateKey
        ].cafeCommissions +=
            financials.cafeCommission;


        dailyFinancials[
            dateKey
        ].orderCosts +=
            financials.orderCosts;


        dailyFinancials[
            dateKey
        ].orders += 1;
    });

    expenses.forEach((expense) => {

        const dateKey =
            getDateKey(expense.date);


        if (!dateKey) {
            return;
        }


        if (
            !dailyFinancials[
            dateKey
            ]
        ) {

            dailyFinancials[
                dateKey
            ] = {

                revenue: 0,

                packageCosts: 0,

                addOnCosts: 0,

                workerCommissions: 0,

                cafeCommissions: 0,

                orderCosts: 0,

                generalExpenses: 0,

                orders: 0,
            };
        }

        dailyFinancials[
            dateKey
        ].generalExpenses +=
            Number(
                expense.amount
            ) || 0;
    });

    const formattedRevenueByDay =
        Object.entries(
            dailyFinancials
        )
            .filter(
                ([, data]) =>
                    data.revenue > 0 ||
                    data.orders > 0
            )
            .sort(
                ([dateA], [dateB]) =>
                    dateA.localeCompare(
                        dateB
                    )
            )
            .map(
                ([date, data]) => ({

                    date,

                    revenue:
                        data.revenue,

                    orders:
                        data.orders,
                })
            );

    const profitByDay =
        Object.entries(
            dailyFinancials
        )
            .sort(
                ([dateA], [dateB]) =>
                    dateA.localeCompare(
                        dateB
                    )
            )
            .map(
                ([date, data]) => {

                    const totalExpensesForDay =
                        data.orderCosts +
                        data.generalExpenses;

                    return {
                        date,
                        revenue: data.revenue,

                        packageCosts: data.packageCosts,
                        addOnCosts: data.addOnCosts,
                        workerCommissions: data.workerCommissions,
                        cafeCommissions: data.cafeCommissions,

                        orderCosts: data.orderCosts,
                        generalExpenses: data.generalExpenses,

                        expenses: totalExpensesForDay,

                        profit: data.revenue - totalExpensesForDay,
                        orders: data.orders,
                    };
                }
            );

    const totalExpenses =
        expenses.reduce(
            (total, expense) =>
                total +
                (Number(expense.amount) || 0),
            0
        );
    const expensesByCategory = {};

    expenses.forEach((expense) => {

        const category =
            expense.category ||
            'other';

        if (
            !expensesByCategory[
            category
            ]
        ) {

            expensesByCategory[
                category
            ] = {

                amount: 0,

                count: 0,
            };
        }

        expensesByCategory[
            category
        ].amount +=
            Number(
                expense.amount
            ) || 0;


        expensesByCategory[
            category
        ].count += 1;
    });
    const expensesByDay = {};

    expenses.forEach((expense) => {
        const dateKey =
            getDateKey(
                expense.date
            );

        if (!dateKey) {
            return;
        }
        if (
            !expensesByDay[
            dateKey
            ]
        ) {
            expensesByDay[
                dateKey
            ] = 0;
        }
        expensesByDay[
            dateKey
        ] +=
            Number(
                expense.amount
            ) || 0;
    });

    const netProfit =
        totalRevenue -
        totalOrderCosts -
        totalExpenses;
    const profitMargin =
        totalRevenue > 0
            ? (
                netProfit /
                totalRevenue
            ) * 100
            : 0;

    res.status(200).json({
        status: 'success',
        data: {
            period,
            from: startDate,
            to: endDate,
            totalRevenue,
            totalExpenses,
            totalPackageRevenue:
                totalRevenue -
                totalAddOnRevenue,
            totalAddOnRevenue,
            totalPackageCosts,
            totalAddOnCosts,
            totalWorkerCommissions,
            totalCafeCommissions,
            totalOrderCosts,
            netProfit,
            profitMargin,
            paidOrders:
                paidOrdersCount,
            completedOrders:
                completedOrdersCount,
            averageOrderValue,
            pendingPayments:
                pendingPaymentsCount,
            todayRevenue,
            revenueByPaymentMethod:
                Object.entries(
                    revenueByPaymentMethod
                ).map(
                    ([method, data]) => ({
                        method,
                        ...data,
                    })
                ),
            revenueByPackage:
                Object.entries(
                    revenueByPackage
                ).map(
                    ([packageName, data]) => ({
                        packageName,
                        ...data,
                    })
                ),
            revenueByAddOn:
                Object.entries(
                    revenueByAddOn
                ).map(
                    ([addOnName, data]) => ({
                        addOnName,
                        ...data,
                    })
                ),
            revenueByDay:
                formattedRevenueByDay,
            profitByDay,
            expensesByCategory:
                Object.entries(
                    expensesByCategory
                ).map(
                    ([category, data]) => ({
                        category,
                        amount:
                            data.amount,
                        count:
                            data.count,
                    })
                ),
            expensesByDay,
            upsellRate,
            ordersWithAddOns,
        },
    });
});
