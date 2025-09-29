import { useState, useEffect } from 'react'
import {
  Box,
  Flex,
  IconButton,
  Menu,
  MenuButton,
  MenuList,
  MenuItem,
  Text,
  HStack,
  useColorMode,
  useColorModeValue,
  Tooltip,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  ModalFooter,
  Button,
  FormControl,
  FormLabel,
  Input,
  useDisclosure,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Switch,
  Select,
  useToast,
  Circle,
  Icon,
  Portal,
} from '@chakra-ui/react'
import { BellIcon, MoonIcon, SunIcon, UserIcon, ArrowLeftOnRectangleIcon, ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline'
import { useNavigate } from 'react-router-dom'
import { authService } from '../../services/authService'
import notificationService from '../../services/notificationService'

function Header() {
  const navigate = useNavigate()
  const user = authService.getCurrentUser()
  const { colorMode, toggleColorMode } = useColorMode()
  
  const rightContainerBg = useColorModeValue(
    'linear-gradient(135deg, rgba(30, 58, 138, 0.2) 0%, rgba(59, 130, 246, 0.2) 100%)',
    'linear(to-b, rgba(126, 34, 206, 0.2) 0%, rgba(219, 39, 119, 0.2) 100%)'
  )
  const rightContainerBorder = useColorModeValue('blue.800', 'pink.600')
  const iconColor = useColorModeValue('white', 'white')
  const hoverBg = useColorModeValue(
    'linear(to-r, blue.300, blue.200)',
    'linear(to-r, purple.500, pink.300)'
  )
  
  const notificationBg = useColorModeValue('whiteAlpha.900', 'gray.800')
  const unreadBg = useColorModeValue('blue.50', 'gray.700')
  const hoverBgColor = useColorModeValue('blue.100', 'gray.700')

  const menuBg = useColorModeValue('white', 'gray.800')
  const menuBorderColor = useColorModeValue('gray.200', 'gray.700')
  const menuItemBg = useColorModeValue('white', 'gray.800')
  const menuItemHoverBg = useColorModeValue('gray.50', 'gray.700')
  const menuTextColor = useColorModeValue('gray.700', 'gray.200')
  const iconBg = useColorModeValue('blue.50', 'whiteAlpha.100')
  const markAllColor = useColorModeValue('blue.500', 'purple.500')

  const handleLogout = () => {
    authService.logout()
    navigate('/login')
  }

  const [notifications, setNotifications] = useState([])
  const [batches, setBatches] = useState([])
  const [rcs, setRcs] = useState([])
  const [search, setSearch] = useState('')
  const [batchFilter, setBatchFilter] = useState('')
  const [rcFilter, setRcFilter] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const limit = 7
  const [selectedCommentId, setSelectedCommentId] = useState(null)
  const [comment, setComment] = useState('')
  const { isOpen: isTableOpen, onOpen: onTableOpen, onClose: onTableClose } = useDisclosure()
  const { isOpen: isCommentOpen, onOpen: onCommentOpen, onClose: onCommentClose } = useDisclosure()
  const toast = useToast()
  const [totalUnread, setTotalUnread] = useState(0)
  const [toastShown, setToastShown] = useState(false)

  const fetchNotifications = async () => {
    try {
      const params = { page, limit }
      if (!showAll) params.status = 1
      if (search) params.search = search
      if (batchFilter) params.batch = batchFilter
      if (rcFilter) params.rcName = rcFilter
      if (user?.role === 'RC' && !rcFilter && !showAll) {
        params.rcName = user?.username
      }
      const res = await notificationService.getAllNotifications(params);
      const flagged = (res && Array.isArray(res.flagged)) ? res.flagged : (Array.isArray(res) ? res : []);
      const totalCount = res?.total ?? (Array.isArray(res) ? res.length : 0);
      setNotifications(flagged);
      setTotal(totalCount)
      setBatches([...new Set(flagged.map(d => d.batch).filter(Boolean))].sort())
      setRcs([...new Set(flagged.map(d => d.rcName).filter(Boolean))].sort())
    } catch (error) {
      console.error('Error fetching flagged students:', error);
      setNotifications([])
      setBatches([])
      setRcs([])
    }
  };

  const fetchUnreadCount = async () => {
    try {
      const params = { status: 1 };
      if (user?.role === 'RC') {
        params.rcName = user.username;
      }
      const res = await notificationService.getAllNotifications(params);
      setTotalUnread(res.total || 0);
    } catch (error) {
      console.error('Error fetching unread count:', error);
    }
  };

  useEffect(() => {
    if (user) {
      fetchUnreadCount();
    }
  }, [user]);

  useEffect(() => {
    fetchNotifications();
  }, [page, showAll, search, batchFilter, rcFilter]);

useEffect(() => {
  if (user && user.role === 'RC' && totalUnread > 0 && !toastShown) {
    toast({
      title: 'Reminder',
      description: (
        <>
          You have {totalUnread} students who haven’t punched in for more than 3 days.
          <br /><br />
          1. Click the bell icon to open the list.<br />
          2. For each student you’ve resolved, toggle the switch OFF.<br />
          3. Add a short comment explaining the resolution (required).
        </>
      ),
      status: 'info',
      duration: null,
      isClosable: true,
      position: 'top',
    })
    setToastShown(true);
  }
}, [totalUnread, user, toast, toastShown]);

  useEffect(() => {
    if (totalUnread === 0) {
      setToastShown(false);
    }
  }, [totalUnread]);

  const unreadCount = totalUnread

  const handleToggle = async (flagged, checked) => {
    if (checked) {
      // to status=1
      await notificationService.updateFlagged(flagged.id, { status: 1 });
    } else {
      // to status=0, open comment
      setSelectedCommentId(flagged.id)
      setComment(flagged.comment || '')
      onCommentOpen()
    }
    fetchNotifications()
    fetchUnreadCount()
  };

  const handleSaveComment = async () => {
    if (!selectedCommentId) return;
    try {
      await notificationService.updateFlagged(selectedCommentId, { comment, status: 0 });
      toast({ title: 'Saved successfully', status: 'success', duration: 2000 })
      onCommentClose()
      fetchNotifications()
      fetchUnreadCount()
    } catch (error) {
      console.error('Error updating flagged student:', error);
    }
  };

  const handleShowAllToggle = (checked) => {
    setShowAll(checked)
    setPage(1)
  }

  const filteredNotifications = notifications // since backend filters

  const totalPages = Math.ceil(total / limit)

  const handlePrevPage = () => {
    if (page > 1) {
      setPage(page - 1)
    }
  }

  const handleNextPage = () => {
    if (page < totalPages) {
      setPage(page + 1)
    }
  }

  const endlessRiverGradient = useColorModeValue(
    'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)',
    'linear(to-b, purple.700, pink.500)'
  );

  const endlessRiverHoverGradient = useColorModeValue(
    'linear-gradient(135deg, #3b82f6 0%, #1e3a8a 100%)',
    'linear(to-b, pink.500, purple.700)'
  );

  const titleGradient = useColorModeValue(
    'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)',
    'white'
  );

  const subtitleColor = useColorModeValue(
    'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)',
    'whiteAlpha.700'
  );

  return (
    <Box bg="transparent" px={{ base: 3, md: 4, lg: 6 }} py={{ base: 2, md: 3 }}>
      <Flex 
        h={{ base: 14, md: 16 }} 
        alignItems="center" 
        justifyContent="space-between" 
        maxW="container.xl" 
        mx="auto"
      >
        <Box>
          <Text
            fontSize={{ base: "lg", md: "xl", lg: "2xl" }}
            fontWeight="bold"
            color={useColorModeValue("gray.800", "white")} // Adjusted to white in dark mode
            lineHeight="1.2"
          >
            FLAME STS
          </Text>
          <Text
            fontSize={{ base: "xs", md: "sm" }}
            fontWeight="medium"
            color={useColorModeValue("gray.600", "whiteAlpha.800")} // Adjusted to whiteAlpha.800 in dark mode
            mt={0.5}
          >
            Biometric-Based Student Monitoring
          </Text>
        </Box>
        <Box
          bgGradient={endlessRiverGradient}
          _hover={{ bgGradient: endlessRiverHoverGradient }}
          backdropFilter="blur(20px)"
          border="1px solid"
          borderColor={rightContainerBorder}
          borderRadius={{ base: "full", md: "2xl" }}
          px={{ base: 2, md: 3, lg: 4 }}
          py={{ base: 1, md: 2 }}
          boxShadow="md"
        >
          <HStack spacing={{ base: 1, md: 3, lg: 4 }}>
            <Tooltip label={`Switch to ${colorMode === 'light' ? 'dark' : 'light'} mode` }>
              <IconButton
                size={{ base: 'sm', md: 'md' }}
                variant="ghost"
                bg="transparent"
                icon={colorMode === 'light' ? <MoonIcon className="h-4 w-4 md:h-5 md:w-5" /> : <SunIcon className="h-4 w-4 md:h-5 md:w-5" />}
                onClick={toggleColorMode}
                aria-label="Toggle color mode"
                color={iconColor}
                _hover={{ bg: hoverBg }}
              />
            </Tooltip>

            <Box position="relative">
              <Box position="relative">
                <IconButton
                  size={{ base: 'sm', md: 'md' }}
                variant="ghost"
                bg="transparent"
                icon={<BellIcon className="h-5 w-5 md:h-6 md:w-6" />}
                aria-label="Flagged Students"
                color={iconColor}
                _hover={{ bg: hoverBg }}
                onClick={onTableOpen}
              />
              {unreadCount > 0 && (
                <Circle size={{ base: "4", md: "5" }} bg="red.500" color="white" position="absolute" top={-1} right={-1} fontSize="xs" fontWeight="bold">
                  {unreadCount}
                </Circle>
              )}
            </Box>
          </Box>

          <Menu>
            <MenuButton 
              as={Flex} 
              align="center" 
              cursor="pointer" 
              bg="transparent"
              p={{ base: 1, md: 2 }} 
              rounded="lg" 
              _hover={{ bg: hoverBg }} 
              transition="all 0.2s"
            >
              <Flex align="center" minW={{ base: "auto", md: "180px", lg: "200px" }}>
                <Box w={{ base: "6", md: "7", lg: "8" }} h={{ base: "6", md: "7", lg: "8" }} rounded="lg" bg={hoverBg} display="flex" alignItems="center" justifyContent="center">
                  <Icon as={UserIcon} w={{ base: "4", md: "5", lg: "6" }} h={{ base: "4", md: "5", lg: "6" }} color={iconColor} />
                </Box>
                <Box ml={{ base: 1, md: 2, lg: 3 }} flex="1" display={{ base: 'none', md: 'block' }}>
                  <Text fontSize={{ base: "xs", md: "sm" }} fontWeight="medium" color="white" noOfLines={1}>{user?.username}</Text>
                  <Text fontSize={{ base: "2xs", md: "xs" }} color="whiteAlpha.800" noOfLines={1}>{user?.email}</Text>
                </Box>
              </Flex>
            </MenuButton>

            {/* Render menu in a portal too to avoid being clipped by layout containers */}
            <Portal>
              <MenuList bg={menuBg} borderColor={menuBorderColor} shadow="lg" py={2} overflow="hidden" zIndex="9999">
                <MenuItem bg={menuItemBg} _hover={{ bg: useColorModeValue('red.50','red.900'), color:'red.500' }} color={menuTextColor} px={{ base:3,md:4}} py={{ base:2,md:3}} fontSize="sm" fontWeight="medium" onClick={handleLogout}>
                  <HStack spacing={{ base:2,md:3}}>
                    <Box p={{ base:1.5,md:2}} bg={useColorModeValue('red.50','whiteAlpha.100')} rounded="md" color={useColorModeValue('red.500','red.300')}><ArrowLeftOnRectangleIcon className="h-4 w-4" /></Box>
                    <Text>Sign out</Text>
                  </HStack>
                </MenuItem>
              </MenuList>
            </Portal>
          </Menu>
        </HStack>
      </Box>
    </Flex>

    {/* Table Modal */}
    <Modal isOpen={isTableOpen} onClose={onTableClose} size="6xl">
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>IN Campus – Missing Punch (≥3 Days)</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <HStack spacing={4} mb={4}>
            <Input
              placeholder="Search by name / cvue"
              value={search}
              onChange={e => setSearch(e.target.value)}
              maxW="300px"
            />
            <Select placeholder="Filter by Batch" value={batchFilter} onChange={e => setBatchFilter(e.target.value)} maxW="200px">
              <option value=''>All</option>
              {batches.map(b => <option key={b} value={b}>{b}</option>)}
            </Select>
            <Select placeholder="Filter by RC" value={rcFilter} onChange={e => setRcFilter(e.target.value)} maxW="200px">
              <option value=''>All</option>
              {rcs.map(rc => <option key={rc} value={rc}>{rc}</option>)}
            </Select>
            <FormControl display="flex" alignItems="center">
              <FormLabel htmlFor="show-all" mb="0">View All</FormLabel>
              <Switch id="show-all" isChecked={showAll} onChange={(e) => handleShowAllToggle(e.target.checked)} />
            </FormControl>
          </HStack>
          <Box overflowX="auto" overflowY="auto" maxH="400px">
            <Table>
              <Thead position="sticky" top="0" zIndex="1" bgGradient="linear(to-r, blue.500, blue.300)">
                <Tr>
                  <Th color="white">Student Name</Th>
                  <Th color="white">Cvue No</Th>
                  <Th color="white">Batch</Th>
                  <Th color="white">RC Name</Th>
                  <Th color="white">No. of Days</Th>
                  <Th color="white">Comment</Th>
                  <Th color="white">Updated At</Th>
                  <Th color="white">Action</Th>
                </Tr>
              </Thead>
              <Tbody>
                {filteredNotifications.length === 0 ? (
                  <Tr>
                    <Td colSpan={8} textAlign="center">No flagged students</Td>
                  </Tr>
                ) : (
                  filteredNotifications.map(flagged => (
                    <Tr key={flagged.id}>
                      <Td>{flagged.studentName}</Td>
                      <Td>{flagged.studentCvueNo}</Td>
                      <Td>{flagged.batch}</Td>
                      <Td>{flagged.rcName}</Td>
                      <Td>{flagged.noOfDays}</Td>
                      <Td>{flagged.comment || 'N/A'}</Td>
                      <Td>{new Date(flagged.updatedAt).toLocaleString()}</Td>
                      <Td>
                        <Switch
                          isChecked={flagged.status === 1}
                          onChange={(e) => handleToggle(flagged, e.target.checked)}
                        />
                      </Td>
                    </Tr>
                  ))
                )}
              </Tbody>
            </Table>
          </Box>
          <Flex justify="center" align="center" mt={4}>
            <Button onClick={handlePrevPage} disabled={page === 1} leftIcon={<ChevronLeftIcon className="h-5 w-5" />}>
              Previous
            </Button>
            <Text mx={4}>
              Page {page} of {totalPages}
            </Text>
            <Button onClick={handleNextPage} disabled={page === totalPages} rightIcon={<ChevronRightIcon className="h-5 w-5" />}>
              Next
            </Button>
          </Flex>
        </ModalBody>
      </ModalContent>
    </Modal>

    {/* Comment Modal */}
    <Modal isOpen={isCommentOpen} onClose={onCommentClose}>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Add Comment</ModalHeader>
        <ModalCloseButton />
        <ModalBody>
          <FormControl>
            <FormLabel>Comment</FormLabel>
            <Input value={comment} onChange={(e) => setComment(e.target.value)} />
          </FormControl>
        </ModalBody>
        <ModalFooter>
          <Button colorScheme="blue" mr={3} onClick={handleSaveComment}>
            Save
          </Button>
          <Button onClick={onCommentClose}>Cancel</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  </Box>
  )
}

export default Header
