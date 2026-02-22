/* eslint-disable react/prop-types */
import React, { useState, useEffect } from 'react';
import {
    Box,
    Table,
    Thead,
    Tbody,
    Tr,
    Th,
    Td,
    IconButton,
    Flex,
    Text,
    Card,
    useToast,
    useColorModeValue,
    Input,
    InputGroup,
    InputLeftElement,
    Stack,
    Select,
    Spinner,
    HStack,
    VStack,
    Badge,
    Tooltip,
    ButtonGroup,
    Button,
} from '@chakra-ui/react';
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    MagnifyingGlassIcon,
    FunnelIcon,
    ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { auditLogService } from '../services/auditLogService';
import { format } from 'date-fns';

function AuditLogs() {
    const [logs, setLogs] = useState([]);
    const [totalCount, setTotalCount] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [filters, setFilters] = useState({
        search: '',
        role: '',
        fromDate: '',
        toDate: '',
    });

    const toast = useToast();
    const bgColor = useColorModeValue('white', 'gray.800');
    const textColor = useColorModeValue('gray.600', 'gray.300');
    const borderColor = useColorModeValue('gray.200', 'gray.600');
    const gradientBg = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
    const titleColor = useColorModeValue('gray.700', 'white');
    const hoverBg = useColorModeValue('gray.50', 'gray.700');

    useEffect(() => {
        fetchLogs();
    }, [currentPage, filters.role, filters.fromDate, filters.toDate]);

    const fetchLogs = async () => {
        setIsLoading(true);
        try {
            const data = await auditLogService.getLogs(currentPage, filters);
            setLogs(data.logs);
            setTotalCount(data.total);
            setTotalPages(data.totalPages);
        } catch (error) {
            toast({
                title: 'Error loading logs',
                description: error.message,
                status: 'error',
                duration: 3000,
            });
        } finally {
            setIsLoading(false);
        }
    };

    const handleSearch = () => {
        setCurrentPage(1);
        fetchLogs();
    };

    const getActionColor = (action) => {
        switch (action) {
            case 'ADD': return 'green';
            case 'UPDATE': return 'blue';
            case 'DELETE': return 'red';
            default: return 'gray';
        }
    };

    return (
        <Box p={8}>
            <Card variant="outline" bg={bgColor} overflow="hidden">
                <Box px={6} py={4}>
                    <Flex justify="space-between" align="center" mb={4}>
                        <Box>
                            <Text fontSize="2xl" fontWeight="bold" color={titleColor}>
                                Audit Logs
                            </Text>
                            <Text color={textColor} fontSize="sm">
                                Track changes and user actions across the system
                            </Text>
                        </Box>
                        <IconButton
                            icon={<ArrowPathIcon className="h-5 w-5" />}
                            onClick={fetchLogs}
                            isLoading={isLoading}
                            aria-label="Refresh logs"
                        />
                    </Flex>

                    {(() => {
                        const today = format(new Date(), 'yyyy-MM-dd');
                        return (
                            <Stack direction={{ base: 'column', md: 'row' }} spacing={4} mb={6}>
                                <InputGroup maxW="300px">
                                    <InputLeftElement pointerEvents="none">
                                        <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" />
                                    </InputLeftElement>
                                    <Input
                                        placeholder="Search name, ID, email..."
                                        value={filters.search}
                                        onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                                        onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                                    />
                                </InputGroup>

                                <Select
                                    maxW="200px"
                                    placeholder="All Roles"
                                    value={filters.role}
                                    onChange={(e) => setFilters({ ...filters, role: e.target.value })}
                                >
                                    <option value="admin">Admin</option>
                                    <option value="RC">RC</option>
                                    <option value="user">User</option>
                                    <option value="Council">Council</option>
                                    <option value="AdminLite">AdminLite</option>
                                </Select>

                                <HStack spacing={2}>
                                    <Text fontSize="sm" fontWeight="medium" color={textColor} whiteSpace="nowrap">From:</Text>
                                    <Input
                                        type="date"
                                        maxW="200px"
                                        value={filters.fromDate}
                                        max={filters.toDate || today}
                                        onChange={(e) => setFilters({ ...filters, fromDate: e.target.value })}
                                        placeholder="From Date"
                                    />
                                </HStack>
                                <HStack spacing={2}>
                                    <Text fontSize="sm" fontWeight="medium" color={textColor} whiteSpace="nowrap">To:</Text>
                                    <Input
                                        type="date"
                                        maxW="200px"
                                        value={filters.toDate}
                                        min={filters.fromDate}
                                        max={today}
                                        onChange={(e) => setFilters({ ...filters, toDate: e.target.value })}
                                        placeholder="To Date"
                                    />
                                </HStack>

                                <Button colorScheme="blue" onClick={handleSearch} leftIcon={<FunnelIcon className="h-4 w-4" />}>
                                    Filter
                                </Button>
                            </Stack>
                        );
                    })()}

                    <Flex justify="space-between" align="center" mb={4}>
                        <Text color={textColor} fontSize="sm">
                            Showing {logs.length} of {totalCount} records
                        </Text>
                        <ButtonGroup isAttached size="sm">
                            <IconButton
                                icon={<ChevronLeftIcon className="h-4 w-4" />}
                                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                                isDisabled={currentPage === 1}
                                aria-label="Previous page"
                            />
                            <Button variant="outline" minW="100px">
                                Page {currentPage} of {totalPages}
                            </Button>
                            <IconButton
                                icon={<ChevronRightIcon className="h-4 w-4" />}
                                onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                                isDisabled={currentPage === totalPages}
                                aria-label="Next page"
                            />
                        </ButtonGroup>
                    </Flex>
                </Box>

                <Box overflowX="auto">
                    <Table variant="simple">
                        <Thead bg={gradientBg}>
                            <Tr>
                                <Th color="white">Timestamp</Th>
                                <Th color="white">User</Th>
                                <Th color="white">Role</Th>
                                <Th color="white">Action</Th>
                                <Th color="white">Table</Th>
                                <Th color="white">Record ID</Th>
                                <Th color="white">Details</Th>
                            </Tr>
                        </Thead>
                        <Tbody>
                            {isLoading ? (
                                <Tr>
                                    <Td colSpan={7} textAlign="center" py={10}>
                                        <Spinner size="xl" color="blue.500" />
                                    </Td>
                                </Tr>
                            ) : logs.length === 0 ? (
                                <Tr>
                                    <Td colSpan={7} textAlign="center" py={10}>
                                        No logs found
                                    </Td>
                                </Tr>
                            ) : (
                                logs.map((log) => (
                                    <Tr key={log.id} _hover={{ bg: hoverBg }}>
                                        <Td fontSize="sm">
                                            {format(new Date(log.createdAt), 'MMM dd, yyyy HH:mm:ss')}
                                        </Td>
                                        <Td>
                                            <VStack align="start" spacing={0}>
                                                <Text fontWeight="medium" fontSize="sm">{log.userName}</Text>
                                                <Text fontSize="xs" color="gray.500">{log.userEmail}</Text>
                                            </VStack>
                                        </Td>
                                        <Td>
                                            <Badge colorScheme="purple">{log.userRole}</Badge>
                                        </Td>
                                        <Td>
                                            <Badge colorScheme={getActionColor(log.action)}>{log.action}</Badge>
                                        </Td>
                                        <Td fontSize="sm">{log.targetTable}</Td>
                                        <Td fontSize="sm" fontFamily="mono">{log.recordId}</Td>
                                        <Td>
                                            <Tooltip label={JSON.stringify(log.details, null, 2)} hasArrow>
                                                <Text fontSize="xs" noOfLines={1} maxW="200px" cursor="help">
                                                    {JSON.stringify(log.details)}
                                                </Text>
                                            </Tooltip>
                                        </Td>
                                    </Tr>
                                ))
                            )}
                        </Tbody>
                    </Table>
                </Box>
            </Card>
        </Box>
    );
}

export default AuditLogs;
